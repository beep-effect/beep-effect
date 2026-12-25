/**
 * Reports a checkout whose `HEAD` moved while a repo-root quality task ran in it.
 *
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { $RepoCliId } from "@beep/identity/packages";
import { GitObjectId } from "@beep/schema/Conformance";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $RepoCliId.create("commands/Quality/internal/CheckoutMove");

/**
 * **Example** (Name the two commits)
 *
 * ```ts
 * import { CheckoutMove } from "@beep/repo-cli/test/Quality"
 *
 * const move = CheckoutMove.make({
 *   from: "19d8b3df005dd9768e003a9efc716d84bf0ad12a",
 *   to: "9fc17c2ed94893ac831ed12b4370c70dfc48a0af",
 * })
 * console.log(move.from === move.to) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CheckoutMove extends S.Opaque<CheckoutMove, { readonly brand: unique symbol }>()(
  S.Struct({ from: GitObjectId, to: GitObjectId }).pipe(
    $I.annoteSchema("CheckoutMove", {
      description: "The two commits a checkout's HEAD named before and after one quality task.",
    })
  )
) {}

const shortSha = Str.slice(0, 11);

const readHead = Effect.fnUntraced(function* (repoRoot: string) {
  const git = yield* Git;
  return yield* Effect.option(git.revParse(repoRoot, "HEAD"));
});

const moveBetween = (before: O.Option<string>, after: O.Option<string>): O.Option<CheckoutMove> =>
  pipe(
    O.all({ from: before, to: after }),
    O.filter(({ from, to }) => from !== to),
    O.flatMap((move) => CheckoutMove.makeOption(move))
  );

const renderCheckoutMove = (task: string, verdict: string, move: CheckoutMove): string =>
  A.join(
    [
      `[beep-cli] ${task}: HEAD moved from ${shortSha(move.from)} to ${shortSha(move.to)} during this run, so its steps may have read files from both commits.`,
      `[beep-cli]   ${verdict} Run \`git reflog -5 --date=iso\` to see what moved HEAD, then rerun on the settled checkout.`,
    ],
    "\n"
  );

/**
 * Run a repo-root task and say so when the checkout's `HEAD` moved underneath it.
 *
 * **Details**
 *
 * A pull, checkout or merge during the run (an editor's automatic
 * `git pull --ff-only`, for example) leaves the task graph planned from one
 * commit while later steps read another; a package the new commit deleted then
 * fails as `Script not found`. The report follows the task's own output, whether
 * it passed or failed. It never changes the result, because committing work that
 * is already on disk also moves `HEAD` and leaves every file as it was.
 *
 * Nothing is reported when either read of `HEAD` fails or the run was
 * interrupted.
 *
 * **Example** (Wrap a task)
 *
 * ```ts
 * import { withCheckoutMoveReport } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(withCheckoutMoveReport("/repo", "lint", Effect.void))) // true
 * ```
 *
 * @param repoRoot - Checkout whose `HEAD` is read before and after the run.
 * @param task - Task name the report starts with.
 * @param run - The task to run.
 * @returns The task's own result.
 * @category use-cases
 * @since 0.0.0
 */
export const withCheckoutMoveReport = Effect.fn("CheckoutMove.withCheckoutMoveReport")(function* <Out, E, R>(
  repoRoot: string,
  task: string,
  run: Effect.Effect<Out, E, R>
) {
  const before = yield* readHead(repoRoot);
  const report = Effect.fnUntraced(function* (verdict: string) {
    const after = yield* readHead(repoRoot);
    yield* O.match(moveBetween(before, after), {
      onNone: () => Effect.void,
      onSome: (move) => Console.warn(renderCheckoutMove(task, verdict, move)),
    });
  });
  return yield* Effect.onExit(
    run,
    Exit.match({
      onSuccess: () => report("This pass may hold for neither commit."),
      onFailure: (cause) =>
        Cause.hasInterruptsOnly(cause) ? Effect.void : report("These failures may exist on neither commit."),
    })
  );
});
