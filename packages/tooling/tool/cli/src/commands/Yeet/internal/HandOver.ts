/**
 * The old Yeet commands that now run a `beep pr` command, and the text of those that ended.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubRest } from "../../../internal/github/GithubRest.ts";
import { checkedOutBranch } from "../../Pr/Checkout.ts";
import { gh } from "../../Pr/Gh.ts";
import { orRefuse } from "../../Pr/internal/MergeRead.ts";
import { prCommand } from "../../Pr/Pr.command.ts";
import { PrError } from "../../Pr/Pr.errors.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import { REPLY_DRAFTS_FILE_NAME } from "./Reply.ts";
import type { GithubPullRequestRecord } from "../../../internal/github/GithubRest.ts";

const BASE = "main";
const REVIEWER_CHECK = "beep-reviewer";
const FULL_COMMIT_LENGTH = 40;
const SHORT_COMMIT_LENGTH = 10;

const runPr = Command.runWith(prCommand, { version: "0.0.0" });

const repeated = (flag: string, values: ReadonlyArray<string>) => A.flatMap(values, (value) => [flag, value]);

/**
 * What to run in place of `beep yeet publish`.
 *
 * **Example** (Name the first command)
 *
 * ```ts import.meta.vitest name="Name the first command"
 * import { PUBLISH_ENDED } from "@beep/repo-cli/test/Yeet"
 *
 * PUBLISH_ENDED.includes("bun run beep push") // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const PUBLISH_ENDED =
  'beep yeet publish has ended. Commit with git, then run `bun run beep push`. For a new pull request, run `bun run beep pr open --title "<type>(<scope>): <summary>" --body-file <file>` after that.';

/**
 * What to run in place of `beep yeet gh`.
 *
 * **Example** (Name the command for a body)
 *
 * ```ts import.meta.vitest name="Name the command for a body"
 * import { GH_ENDED } from "@beep/repo-cli/test/Yeet"
 *
 * GH_ENDED.includes("beep pr body") // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const GH_ENDED =
  "beep yeet gh has ended. Use `bun run beep pr body`, `pr ready`, `pr list` and `pr merge`, and plain gh for the rest: `gh pr comment`, `gh pr edit --add-label`, `gh run rerun --failed`, `gh run cancel`.";

/**
 * Fails with the text of a command that ended.
 *
 * **Example** (Refuse an ended command)
 *
 * ```ts import.meta.vitest name="Refuse an ended command"
 * import { PUBLISH_ENDED, refuseEnded } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * Effect.runSync(Effect.flip(refuseEnded(PUBLISH_ENDED))).message === PUBLISH_ENDED // => true
 * ```
 *
 * @param message - What to run instead.
 * @returns An effect that always fails with the message.
 * @category errors
 * @since 0.0.0
 */
export const refuseEnded = (message: string) => Effect.fail(YeetCommandError.make({ message, exitCode: 2 }));

const requiresReviewer = Effect.fnUntraced(function* () {
  const rest = yield* GithubRest;
  const required = yield* rest.requiredStatusContexts(BASE).pipe(Effect.orElseSucceed(A.empty<string>));
  return A.contains(required, REVIEWER_CHECK);
});

const namedCommit = (pull: GithubPullRequestRecord, sha: string) => {
  if (Str.length(sha) === FULL_COMMIT_LENGTH) return Effect.succeed(sha);
  return Str.length(sha) >= SHORT_COMMIT_LENGTH && Str.startsWith(sha)(pull.headSha)
    ? Effect.succeed(pull.headSha)
    : Effect.fail(PrError.make({ message: `#${pull.number} is at ${pull.headSha}, not at ${sha}.` }));
};

/**
 * Merges through `beep pr merge`, unless only the old gate can judge the pull request.
 *
 * **Details**
 *
 * A stacked pull request, one whose base is not `main`, and any pull request while `main`
 * requires `beep-reviewer` go to the old gate. A commit of 10 characters or more is
 * completed from the head of the pull request, and refused when it is another commit.
 *
 * **Example** (Reference the hand-over)
 *
 * ```ts import.meta.vitest name="Reference the hand-over"
 * import { handOverMergeGate } from "@beep/repo-cli/test/Yeet"
 *
 * typeof handOverMergeGate // => "function"
 * ```
 *
 * @param options - The pull request, the commit, the checks that may stay red, and whether to only decide.
 * @param oldGate - The old gate, for the pull requests that need it.
 * @returns Nothing. A pull request that may not merge fails with the reasons.
 * @category workflows
 * @since 0.0.0
 */
export const handOverMergeGate = Effect.fn("Yeet.handOverMergeGate")(function* <E, R>(
  {
    dryRun,
    pr,
    sha,
    tolerate,
  }: {
    readonly dryRun: boolean;
    readonly pr: number;
    readonly sha: string;
    readonly tolerate: ReadonlyArray<string>;
  },
  oldGate: Effect.Effect<void, E, R>
) {
  const rest = yield* GithubRest;
  const pull = yield* rest.pullRequest(pr).pipe(orRefuse(`#${pr}:`));
  const reviewer = yield* requiresReviewer();
  if (O.isSome(pull.stack) || pull.baseRef !== BASE || reviewer) return yield* oldGate;
  const commit = yield* namedCommit(pull, sha);
  return yield* runPr([
    "merge",
    `${pr}`,
    "--head",
    commit,
    ...repeated("--allow-red", tolerate),
    ...(dryRun ? ["--dry-run"] : []),
  ]);
});

const decodeNumber = S.decodeEffect(S.FiniteFromString);

const numberOfBranch = Effect.fnUntraced(function* (cwd: string) {
  const branch = yield* checkedOutBranch(cwd);
  const number = yield* gh(cwd, ["pr", "view", branch, "--json", "number", "--jq", ".number"], "");
  return yield* decodeNumber(number);
});

/**
 * Merges the pull request of the checked-out branch at the local commit.
 *
 * **Example** (Reference the hand-over)
 *
 * ```ts import.meta.vitest name="Reference the hand-over"
 * import { handOverMerge } from "@beep/repo-cli/test/Yeet"
 *
 * typeof handOverMerge // => "function"
 * ```
 *
 * @returns Nothing. A pull request that may not merge fails with the reasons.
 * @category workflows
 * @since 0.0.0
 */
export const handOverMerge = Effect.fn("Yeet.handOverMerge")(function* () {
  const git = yield* Git;
  const cwd = process.cwd();
  const number = yield* numberOfBranch(cwd);
  const head = yield* git.revParse(cwd, "HEAD");
  return yield* runPr(["merge", `${number}`, "--head", head]);
});

/**
 * Marks the pull request of the checked-out branch ready for review.
 *
 * **Example** (Reference the hand-over)
 *
 * ```ts import.meta.vitest name="Reference the hand-over"
 * import { handOverReady } from "@beep/repo-cli/test/Yeet"
 *
 * typeof handOverReady // => "function"
 * ```
 *
 * @param inherited - Each red check that main has too, as `<check>=<reason>`.
 * @returns Nothing. A pull request that may not become ready fails with the reason.
 * @category workflows
 * @since 0.0.0
 */
export const handOverReady = Effect.fn("Yeet.handOverReady")(function* (inherited: ReadonlyArray<string>) {
  const number = yield* numberOfBranch(process.cwd());
  return yield* runPr(["ready", `${number}`, ...repeated("--inherited", inherited)]);
});

/**
 * Posts the drafted answers of the checkout.
 *
 * **Example** (Reference the hand-over)
 *
 * ```ts import.meta.vitest name="Reference the hand-over"
 * import { handOverReply } from "@beep/repo-cli/test/Yeet"
 *
 * typeof handOverReply // => "function"
 * ```
 *
 * @param packetDir - The folder of the drafts, from the root of the checkout.
 * @returns Nothing. A draft that could not be posted fails the command.
 * @category workflows
 * @since 0.0.0
 */
export const handOverReply = Effect.fn("Yeet.handOverReply")(function* (packetDir: string) {
  const git = yield* Git;
  const path = yield* Path.Path;
  const root = yield* git.repoRoot(process.cwd());
  return yield* runPr(["reply", "--from", path.resolve(root, packetDir, REPLY_DRAFTS_FILE_NAME)]);
});

/**
 * Opens a pull request through `beep pr open`.
 *
 * **Details**
 *
 * It takes a title and a body file. `--draft` and `--plan` are refused, because the new command
 * opens a pull request that is ready for review and has no plan.
 *
 * **Example** (Reference the hand-over)
 *
 * ```ts import.meta.vitest name="Reference the hand-over"
 * import { handOverOpen } from "@beep/repo-cli/test/Yeet"
 *
 * typeof handOverOpen // => "function"
 * ```
 *
 * @param options - The title, the body file and the two refused switches.
 * @returns Nothing. A refused option or a missing text fails with the new command.
 * @category workflows
 * @since 0.0.0
 */
export const handOverOpen = Effect.fn("Yeet.handOverOpen")(function* ({
  bodyFile,
  draft,
  plan,
  title,
}: {
  readonly bodyFile: string;
  readonly draft: boolean;
  readonly plan: boolean;
  readonly title: string;
}) {
  if (draft || plan || Str.isEmpty(title) || Str.isEmpty(bodyFile)) {
    return yield* YeetCommandError.make({
      message:
        'beep yeet open now runs `bun run beep pr open --title "<title>" --body-file <file>`. Give it both. In place of --draft, pass --hold to `pr open`: nobody merges it before you take the label owner-merge-hold off. There is no --plan.',
      exitCode: 2,
    });
  }
  return yield* runPr(["open", "--title", title, "--body-file", bodyFile]);
});
