/**
 * Linked-worktree teardown for Yeet merged previews.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import * as Effect from "effect/Effect";

/**
 * Remove a linked worktree with `git worktree remove --force`, then prune.
 *
 * **Details**
 *
 * `--force` is the designed teardown for synthetic preview worktrees: their
 * commit exists only to be checked out, so local changes inside them are never
 * work to preserve. The removal goes through `@beep/git`'s `Git.worktreeRemove`,
 * which refuses an option-like path before spawning. `Git.worktreePrune`
 * always runs afterwards so a registration whose directory already vanished
 * is dropped too. Every failure, spawn failures included, is absorbed.
 *
 * **Example** (Tear down a preview worktree)
 *
 * ```ts
 * import { removeGitWorktree } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect"
 *
 * const removal = removeGitWorktree("/repo", "/repo/.beep/yeet/merged-preview-1234")
 * console.log(Effect.isEffect(removal)) // true
 * ```
 *
 * @param repoRoot - Checkout that owns the worktree registration.
 * @param worktreePath - Linked worktree directory to remove.
 * @returns Whether `git worktree remove --force` exited 0.
 * @category mutations
 * @since 0.0.0
 */
export const removeGitWorktree = Effect.fn("GitWorktree.removeGitWorktree")(function* (
  repoRoot: string,
  worktreePath: string
): Effect.fn.Return<boolean, never, Git> {
  const git = yield* Git;
  const removed = yield* git.worktreeRemove(repoRoot, worktreePath, { force: true }).pipe(Effect.isSuccess);
  yield* git.worktreePrune(repoRoot).pipe(Effect.ignore);
  return removed;
});
