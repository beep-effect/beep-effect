import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { OPEN_FOOTER } from "@beep/repo-cli/commands/Pr/internal/BodyFooter";
import { readyCommand } from "@beep/repo-cli/commands/Pr/Ready.command";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as Str from "effect/String";
import {
  encodeJson,
  PrCliLayer,
  printedLines,
  stdinOf,
  threadNode,
  threadsAnswer,
  writesOf,
} from "./support/PrCommandTest.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

const HEAD = Str.repeat(40)("a");
const OTHER_HEAD = Str.repeat(40)("b");

const VIEW = "gh pr view 7 --json body,headRefOid,isDraft,labels,state";
const THREADS = "gh api graphql --paginate --slurp -F owner={owner} -F name={repo} -F number=7 -F query=@-";
const REQUIRED = "gh pr checks 7 --required --json name,bucket";
const CHECKS = "gh pr checks 7 --json name,bucket";
const EDIT = "gh pr edit 7 --body-file -";
const FLIP = "gh pr ready 7";
const LABEL = "gh pr edit 7 --add-label ready-for-heavy";
const READY = "#7 is ready for review at aaaaaaaaaa.";

type Fields = Readonly<Record<string, unknown>>;

interface Given {
  readonly after?: Fields;
  readonly answers?: Readonly<Record<string, ScriptResult.Encoded>>;
  readonly before?: Fields;
  readonly checks?: Readonly<Record<string, string>>;
  readonly latest?: Fields;
  readonly thread?: Fields;
}

const programsWith = Effect.fnUntraced(function* (given: Given) {
  const draft = { body: "Text.\n", headRefOid: HEAD, isDraft: true, labels: [], state: "OPEN" };
  const before = yield* encodeJson({ ...draft, ...given.before });
  const latest = yield* encodeJson({ ...draft, ...given.before, ...given.latest });
  const after = yield* encodeJson({ ...draft, isDraft: false, ...given.after });
  const threads = yield* threadsAnswer([
    threadNode(given.thread ?? { isResolved: true, resolvedBy: { login: "reviewer" } }),
  ]);
  const required = yield* encodeJson([
    { name: "Gate", bucket: "pass" },
    { name: "Security", bucket: "pass" },
  ]);
  const buckets: Readonly<Record<string, string>> = { Lint: "pass", ...given.checks };
  const checks = yield* encodeJson(A.map(R.toEntries(buckets), ([name, bucket]) => ({ name, bucket })));
  const script: Readonly<Record<string, ScriptResult.Encoded>> = {
    [THREADS]: { stdout: threads },
    [REQUIRED]: { stdout: required },
    [CHECKS]: { stdout: checks },
    [EDIT]: {},
    [FLIP]: {},
    [LABEL]: {},
    ...given.answers,
  };
  let views = 0;
  return ScriptedSpawner.make((command, args) => {
    const call = A.join([command, ...args], " ");
    return call === VIEW ? { stdout: [before, latest][views++] ?? after } : (script[call] ?? { exit: 1 });
  });
});

const runReady = Command.runWith(readyCommand, { version: "test" });

const inherited = (reason: string) => ["--inherited", reason];

const FLIPPED: ReadonlyArray<{
  readonly when: string;
  readonly given: Given;
  readonly args: ReadonlyArray<string>;
  readonly lines: ReadonlyArray<string>;
}> = [
  { when: "nothing is red", given: {}, args: [], lines: [READY] },
  { when: "only Gate is red", given: { checks: { Gate: "fail" } }, args: [], lines: [READY] },
  {
    when: "a required check still runs and another check is red",
    given: { checks: { Lint: "pending", "Heavy / Coverage Regression": "fail" } },
    args: [],
    lines: [READY],
  },
  {
    when: "a check with a reason is not red",
    given: {},
    args: inherited("Lint=main has it too"),
    lines: ["Lint is not a red required check. Its reason is not used.", READY],
  },
];

const section = (line: string) =>
  `<!-- yeet-inherited-reds:start -->\n## Inherited reds (S11) at aaaaaaaaaa\n\n${line}\n<!-- yeet-inherited-reds:end -->`;

const OLD_SECTION = Str.replaceAll(section("- `Lint`: old"), "aaaaaaaaaa", "bbbbbbbbbb");
const LINT_LINE = "- `Lint`: main has it too, see $& and a=b";

const BODIES: ReadonlyArray<{
  readonly when: string;
  readonly body: string;
  readonly lint: string;
  readonly args: ReadonlyArray<string>;
  readonly written: string;
}> = [
  {
    when: "puts the section before the footer",
    body: `Text.\n\n${OPEN_FOOTER}\n`,
    lint: "fail",
    args: inherited("Lint=main has it too, see $& and a=b"),
    written: `Text.\n\n${section(LINT_LINE)}\n\n${OPEN_FOOTER}`,
  },
  {
    when: "puts the section at the end of a body without a footer",
    body: "Text.\n",
    lint: "fail",
    args: inherited("Lint=main has it too, see $& and a=b"),
    written: `Text.\n\n${section(LINT_LINE)}`,
  },
  {
    when: "replaces an old section in its place",
    body: `Text.\n\n${OLD_SECTION}\n\nMore.\n`,
    lint: "fail",
    args: inherited("Lint=main has it too, see $& and a=b"),
    written: `Text.\n\n${section(LINT_LINE)}\n\nMore.\n`,
  },
  {
    when: "writes None into an old section when nothing is red",
    body: `Text.\n\n${OLD_SECTION}\n\n${OPEN_FOOTER}\n`,
    lint: "pass",
    args: [],
    written: `Text.\n\n${section("None: no required check is red on this head.")}\n\n${OPEN_FOOTER}\n`,
  },
];

const REFUSED: ReadonlyArray<{
  readonly when: string;
  readonly given: Given;
  readonly args: ReadonlyArray<string>;
  readonly says: string;
}> = [
  { when: "it is merged", given: { before: { state: "MERGED" } }, args: [], says: "#7 is not open: MERGED." },
  {
    when: "a review thread waits for an answer",
    given: { thread: {} },
    args: [],
    says: "bun run beep pr threads 7",
  },
  {
    when: "the review threads cannot be read",
    given: { answers: { [THREADS]: { exit: 1, stderr: "HTTP 502" } } },
    args: [],
    says: "HTTP 502",
  },
  {
    when: "Gate and Lint are red",
    given: { checks: { Gate: "fail", Lint: "fail" } },
    args: [],
    says: "Required checks are red: Lint.",
  },
  {
    when: "a required check was cancelled",
    given: { checks: { Lint: "cancel" } },
    args: [],
    says: "Required checks are red: Lint.",
  },
  {
    when: "the head has changed before the flip",
    given: { latest: { headRefOid: OTHER_HEAD } },
    args: [],
    says: "#7 has a new head. Nothing is changed.",
  },
  {
    when: "the head has changed before a reason goes into the body",
    given: { checks: { Lint: "fail" }, latest: { headRefOid: OTHER_HEAD } },
    args: inherited("Lint=main has it too"),
    says: "#7 has a new head. Nothing is changed.",
  },
  {
    when: "a check is red that only GitHub calls required",
    given: { checks: { Security: "fail" } },
    args: [],
    says: "Required checks are red: Security.",
  },
  {
    when: "only one of the red checks has a reason",
    given: { checks: { Lint: "fail", SAST: "fail", "Heavy / Check": "fail" } },
    args: inherited("SAST=main has it too"),
    says: "Required checks are red: Lint, Heavy / Check.",
  },
  {
    when: "no required check is reported",
    given: { answers: { [REQUIRED]: { exit: 1, stderr: "no required checks reported" } } },
    args: [],
    says: "no required checks reported",
  },
  {
    when: "no check is reported",
    given: { answers: { [CHECKS]: { exit: 1, stderr: "no checks reported" } } },
    args: [],
    says: "no checks reported",
  },
  {
    when: "the body has a start marker without an end",
    given: { before: { body: "Text.\n<!-- yeet-inherited-reds:start -->" } },
    args: [],
    says: "unmatched or repeated yeet-inherited-reds markers",
  },
  {
    when: "the body has two sections",
    given: { before: { body: `${OLD_SECTION}\n${OLD_SECTION}` }, checks: { Lint: "fail" } },
    args: inherited("Lint=main has it too"),
    says: "unmatched or repeated yeet-inherited-reds markers",
  },
];

const READY_ALREADY: ReadonlyArray<{
  readonly does: string;
  readonly labels: ReadonlyArray<string>;
  readonly writes: ReadonlyArray<string>;
}> = [
  { does: "sets only the missing label on", labels: ["size/M"], writes: [LABEL] },
  { does: "writes nothing to", labels: ["size/M", "ready-for-heavy"], writes: [] },
];

const UNCONFIRMED: ReadonlyArray<{ readonly when: string; readonly after: Fields; readonly says: string }> = [
  { when: "the head has changed", after: { headRefOid: OTHER_HEAD }, says: `GitHub shows it ready at ${OTHER_HEAD}` },
  { when: "it is still a draft", after: { isDraft: true }, says: `GitHub shows a draft at ${HEAD}` },
];

it.layer(PrCliLayer, { timeout: "60 seconds" })("beep pr ready", (it) => {
  it.effect.each(FLIPPED)("flips the draft, then sets the label, when $when", ({ args, given, lines }) =>
    Effect.gen(function* () {
      const spawner = yield* programsWith(given);
      const printed = yield* runReady(["7", ...args]).pipe(printedLines(spawner));
      expect(printed).toEqual(lines);
      expect(writesOf(spawner)).toEqual([FLIP, LABEL]);
    })
  );

  it.effect.each(BODIES)("$when, before the flip", ({ args, body, lint, written }) =>
    Effect.gen(function* () {
      const spawner = yield* programsWith({ before: { body }, checks: { Lint: lint } });
      const printed = yield* runReady(["7", ...args]).pipe(printedLines(spawner));
      expect(printed).toEqual([READY]);
      expect(writesOf(spawner)).toEqual([EDIT, FLIP, LABEL]);
      const [edit] = A.filter(spawner.spawns, (spawn) => A.contains(spawn.args, "--body-file"));
      const text = yield* stdinOf(edit);
      expect(text).toBe(written);
    })
  );

  it.effect(
    "keeps what another person wrote into the body while the checks were read",
    Effect.fnUntraced(function* () {
      const spawner = yield* programsWith({
        checks: { Lint: "fail" },
        latest: { body: "Text of another person.\n" },
      });
      yield* runReady(["7", ...inherited("Lint=main has it too, see $& and a=b")]).pipe(printedLines(spawner));
      const [edit] = A.filter(spawner.spawns, (spawn) => A.contains(spawn.args, "--body-file"));
      const text = yield* stdinOf(edit);
      expect(text).toBe(`Text of another person.\n\n${section(LINT_LINE)}`);
    })
  );

  it.effect.each(REFUSED)("writes nothing when $when", ({ args, given, says }) =>
    Effect.gen(function* () {
      const spawner = yield* programsWith(given);
      const refusal = yield* runReady(["7", ...args]).pipe(printedLines(spawner), Effect.flip);
      expect(refusal.message).toContain(says);
      expect(writesOf(spawner)).toEqual([]);
    })
  );

  it.effect.each([REQUIRED, CHECKS])("writes nothing when the list is empty from %s", (call) =>
    Effect.gen(function* () {
      const spawner = yield* programsWith({ answers: { [call]: { stdout: "[]" } } });
      const failure = yield* runReady(["7"]).pipe(printedLines(spawner), Effect.flip);
      expect(failure._tag).toBe("SchemaError");
      expect(writesOf(spawner)).toEqual([]);
    })
  );

  it.effect.each(READY_ALREADY)("$does a pull request that is no draft", ({ labels, writes }) =>
    Effect.gen(function* () {
      const before = { isDraft: false, labels: A.map(labels, (name) => ({ name })) };
      const spawner = yield* programsWith({ before });
      const printed = yield* runReady(["7"]).pipe(printedLines(spawner));
      expect(printed).toEqual(["#7 is ready for review already."]);
      expect(writesOf(spawner)).toEqual(writes);
    })
  );

  it.effect.each(UNCONFIRMED)("fails and sets no label when $when after the flip", ({ after, says }) =>
    Effect.gen(function* () {
      const spawner = yield* programsWith({ after });
      const failure = yield* runReady(["7"]).pipe(printedLines(spawner), Effect.flip);
      expect(failure.message).toContain(says);
      expect(writesOf(spawner)).toEqual([FLIP]);
    })
  );

  it.effect(
    "sets no label on a draft that has it already",
    Effect.fnUntraced(function* () {
      const spawner = yield* programsWith({ after: { labels: [{ name: "ready-for-heavy" }] } });
      const printed = yield* runReady(["7"]).pipe(printedLines(spawner));
      expect(printed).toEqual([READY]);
      expect(writesOf(spawner)).toEqual([FLIP]);
    })
  );

  it.effect(
    "succeeds and prints the command to run when the label cannot be set",
    Effect.fnUntraced(function* () {
      const spawner = yield* programsWith({ answers: { [LABEL]: { exit: 1, stderr: "HTTP 502" } } });
      const printed = yield* runReady(["7"]).pipe(printedLines(spawner));
      expect(printed).toEqual([expect.stringContaining(`The heavy checks may not start. Run: ${LABEL}\n`), READY]);
    })
  );

  it.effect.each(["Lint", "Lint=", "Lint= ", "=main has it too"])(
    "runs no program at all with --inherited %j",
    (reason) =>
      Effect.gen(function* () {
        const spawner = yield* programsWith({});
        const refusal = yield* runReady(["7", ...inherited(reason)]).pipe(printedLines(spawner), Effect.flip);
        expect(refusal).toMatchObject({ _tag: "ShowHelp", errors: [{ option: "inherited" }] });
        expect(spawner.spawns).toEqual([]);
      })
  );
});
