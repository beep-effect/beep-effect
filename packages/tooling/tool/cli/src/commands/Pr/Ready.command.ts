/**
 * The command that marks a draft pull request ready for review.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { gh } from "./Gh.ts";
import { joinBlocks, withFooterOf } from "./internal/BodyFooter.ts";
import { numberArgument, readPullRequest } from "./internal/PullRequest.ts";
import { readReviewThreads } from "./internal/ReviewThreads.ts";
import { PrError } from "./Pr.errors.ts";
import type { PullRequest } from "./internal/PullRequest.ts";

const BEHIND_GATE = [
  "Lint",
  "Heavy / Check",
  "Test Unit",
  "Heavy / Test Integration",
  "Heavy / Docgen",
  "Codegen Drift",
  "Repo Sanity",
  "Commitlint",
  "SAST",
  "Heavy / Doctest",
  "JSDoc Ratchet",
];

const HEAVY_LABEL = "ready-for-heavy";

const REDS_START = "<!-- yeet-inherited-reds:start -->";
const REDS_END = "<!-- yeet-inherited-reds:end -->";
const REDS_MARKERS = /<!-- yeet-inherited-reds:(?:start|end) -->/gu;
const REDS_SECTION = /<!-- yeet-inherited-reds:start -->[\s\S]*<!-- yeet-inherited-reds:end -->/u;

type Reasons = Readonly<Record<string, string>>;

const decodeChecks = S.decodeEffect(S.fromJsonString(S.NonEmptyArray(S.Struct({ bucket: S.String, name: S.String }))));

const readChecks = Effect.fnUntraced(function* (cwd: string, number: number, only: ReadonlyArray<string>) {
  const answer = yield* gh(cwd, ["pr", "checks", `${number}`, ...only, "--json", "name,bucket"], "");
  return yield* decodeChecks(answer);
});

const readRedRequiredChecks = Effect.fn("Pr.readRedRequiredChecks")(function* (cwd: string, number: number) {
  const marked = yield* readChecks(cwd, number, ["--required"]);
  const required = [...BEHIND_GATE, ...A.map(marked, (check) => check.name)];
  const checks = yield* readChecks(cwd, number, []);
  const red = A.filter(
    checks,
    ({ bucket, name }) => (bucket === "fail" || bucket === "cancel") && name !== "Gate" && A.contains(required, name)
  );
  return A.dedupe(A.map(red, (check) => check.name));
});

const withInheritedReds = Effect.fnUntraced(function* (body: string, reasons: Reasons, head: string) {
  const reds = A.map(R.toEntries(reasons), ([check, reason]) => `- \`${check}\`: ${reason}`);
  const none = A.isReadonlyArrayEmpty(reds);
  const section = A.join(
    [
      REDS_START,
      `## Inherited reds (S11) at ${Str.takeLeft(head, 10)}`,
      "",
      ...(none ? ["None: no required check is red on this head."] : reds),
      REDS_END,
    ],
    "\n"
  );
  const found = A.fromIterable(Str.matchAll(body, REDS_MARKERS));
  const markers = A.join(
    A.map(found, (match) => match[0]),
    ""
  );
  if (Str.isEmpty(markers)) return none ? body : withFooterOf(body)(joinBlocks(body, section));
  if (markers !== `${REDS_START}${REDS_END}`) {
    return yield* PrError.make({
      message: "The body has unmatched or repeated yeet-inherited-reds markers. Repair them by hand first.",
    });
  }
  return A.join(Str.split(body, REDS_SECTION), section);
});

const admitHeavy = Effect.fnUntraced(function* (cwd: string, number: number, labels: PullRequest["labels"]) {
  if (A.some(labels, (label) => label.name === HEAVY_LABEL)) return;
  const edit = ["pr", "edit", `${number}`, "--add-label", HEAVY_LABEL];
  yield* gh(cwd, edit, "").pipe(
    Effect.catch((error) =>
      Console.log(`The heavy checks may not start. Run: gh ${A.join(edit, " ")}\n${error.message}`)
    )
  );
});

const readReasonsInUse = Effect.fnUntraced(function* (cwd: string, number: number, inherited: Reasons) {
  const threads = yield* readReviewThreads(cwd, number);
  if (A.some(threads, (thread) => thread.waiting)) {
    return yield* PrError.make({
      message: `Review threads wait for an answer. List them: bun run beep pr threads ${number}`,
    });
  }
  const red = yield* readRedRequiredChecks(cwd, number);
  const unnamed = A.filter(red, (check) => !R.has(inherited, check));
  if (A.isReadonlyArrayNonEmpty(unnamed)) {
    return yield* PrError.make({
      message: `Required checks are red: ${A.join(unnamed, ", ")}. Fix them, or name each one that main has too: --inherited "<check>=<reason>"`,
    });
  }
  yield* Effect.forEach(
    A.difference(R.keys(inherited), red),
    (check) => Console.log(`${check} is not a red required check. Its reason is not used.`),
    { concurrency: 1, discard: true }
  );
  return R.filter(inherited, (_reason, check) => A.contains(red, check));
});

const flipAt = Effect.fnUntraced(function* (cwd: string, number: number, head: string, reasons: Reasons) {
  const latest = yield* readPullRequest(cwd, number);
  if (latest.headRefOid !== head) {
    return yield* PrError.make({ message: `#${number} has a new head. Nothing is changed. Run the command again.` });
  }
  const body = yield* withInheritedReds(latest.body, reasons, head);
  if (body !== latest.body) yield* gh(cwd, ["pr", "edit", `${number}`, "--body-file", "-"], body);
  yield* gh(cwd, ["pr", "ready", `${number}`], "");
  const after = yield* readPullRequest(cwd, number);
  if (after.isDraft || after.headRefOid !== head) {
    return yield* PrError.make({
      message: `#${number} was to be ready at ${head}. GitHub shows ${after.isDraft ? "a draft" : "it ready"} at ${after.headRefOid}. Look at it before you go on.`,
    });
  }
  return after;
});

const markReady = Effect.fn("Pr.markReady")(function* (cwd: string, number: number, inherited: Reasons) {
  const before = yield* readPullRequest(cwd, number);
  if (before.state !== "OPEN") return yield* PrError.make({ message: `#${number} is not open: ${before.state}.` });
  if (!before.isDraft) {
    yield* admitHeavy(cwd, number, before.labels);
    return yield* Console.log(`#${number} is ready for review already.`);
  }
  const reasons = yield* readReasonsInUse(cwd, number, inherited);
  const after = yield* flipAt(cwd, number, before.headRefOid, reasons);
  yield* admitHeavy(cwd, number, after.labels);
  return yield* Console.log(`#${number} is ready for review at ${Str.takeLeft(before.headRefOid, 10)}.`);
});

/**
 * Marks a draft pull request ready for review and starts its heavy checks.
 *
 * **Details**
 *
 * It refuses while a review thread waits for an answer or a required check is
 * red or cancelled. `--inherited "<check>=<reason>"` lets one such check pass and
 * writes the reason into the body. Checks that still run do not hold it. It reads
 * the pull request again before and after the change and fails if the head has
 * changed. A pull request that is ready already only gets its missing label.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { readyCommand } from "@beep/repo-cli/commands/Pr/Ready.command"
 *
 * readyCommand.name // => "ready"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const readyCommand = Command.make(
  "ready",
  {
    inherited: Flag.KeyValuePair("inherited").pipe(
      Flag.filter(
        (reasons) => R.every(reasons, (reason) => Str.isNonEmpty(Str.trim(reason))),
        () => "Give each check a reason: <check>=<reason>"
      ),
      Flag.withDefault(R.empty<string, string>()),
      Flag.withDescription('A red check that main has too, as "<check>=<reason>". Repeat it for each check')
    ),
    number: numberArgument,
  },
  ({ inherited, number }) => markReady(process.cwd(), number, inherited)
).pipe(Command.withDescription("Mark a draft pull request ready for review and start its heavy checks."));
