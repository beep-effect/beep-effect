/**
 * What a push needs to know about the checkout: its branch and where origin pushes to.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { PrError } from "./Pr.errors.ts";

const isOriginUrl = S.is(
  S.String.check(
    S.isPattern(
      /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)beep-effect\/beep-effect(?:\.git)?$/u
    )
  )
);

/**
 * Reads the checked-out feature branch, and refuses a detached HEAD and `main`.
 *
 * **Example** (Read the branch of a checkout)
 *
 * ```ts import.meta.vitest name="Read the branch of a checkout"
 * import { Git } from "@beep/git/Git"
 * import { checkedOutBranch } from "@beep/repo-cli/commands/Pr/Checkout"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const git = Git.makeTest({ currentBranch: () => Effect.succeed(O.some("feat/x")) })
 * const branch = checkedOutBranch("/repo").pipe(Effect.provideService(Git, git))
 * Effect.runSync(branch) // => "feat/x"
 * ```
 *
 * @param cwd - A folder inside the checkout.
 * @returns The short branch name.
 * @category utilities
 * @since 0.0.0
 */
export const checkedOutBranch = Effect.fn("Pr.checkedOutBranch")(function* (cwd: string) {
  const git = yield* Git;
  const branch = yield* git.currentBranch(cwd, { mode: "show-current" });
  if (O.isNone(branch)) {
    return yield* PrError.make({ message: "HEAD is detached. Check out a feature branch." });
  }
  if (branch.value === "main") {
    return yield* PrError.make({ message: "main changes only through a pull request. Check out a feature branch." });
  }
  return branch.value;
});

/**
 * Reads the one URL origin pushes to, and refuses any other repository.
 *
 * **Details**
 *
 * Git pushes to every configured push URL, so more than one is refused. The
 * returned URL is the one git uses, after its `insteadOf` rewrites.
 *
 * **Example** (Read the push URL of a checkout)
 *
 * ```ts import.meta.vitest name="Read the push URL of a checkout"
 * import { Git } from "@beep/git/Git"
 * import { originUrl } from "@beep/repo-cli/commands/Pr/Checkout"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const url = "https://github.com/beep-effect/beep-effect.git"
 * const git = Git.makeTest({
 *   configGetAll: () => Effect.succeed([url]),
 *   remoteUrl: () => Effect.succeed(O.some(url)),
 * })
 * const read = originUrl("/repo").pipe(Effect.provideService(Git, git))
 * Effect.runSync(read) === url // => true
 * ```
 *
 * @param cwd - A folder inside the checkout.
 * @returns The push URL.
 * @category utilities
 * @since 0.0.0
 */
export const originUrl = Effect.fn("Pr.originUrl")(function* (cwd: string) {
  const git = yield* Git;
  const pushUrls = yield* git.configGetAll(cwd, "remote.origin.pushurl");
  const configured = A.isReadonlyArrayNonEmpty(pushUrls) ? pushUrls : yield* git.configGetAll(cwd, "remote.origin.url");
  const url = yield* git.remoteUrl(cwd, { push: true });
  if (A.length(configured) !== 1 || O.isNone(url) || !isOriginUrl(url.value)) {
    return yield* PrError.make({
      message: "origin must have exactly one push URL, and it must be beep-effect/beep-effect on GitHub.",
    });
  }
  return url.value;
});

/**
 * Asks a remote whether one of its refs is at a given commit.
 *
 * **Example** (Ask for a branch that the remote does not have)
 *
 * ```ts import.meta.vitest name="Ask for a branch that the remote does not have"
 * import { Git } from "@beep/git/Git"
 * import { remoteShows } from "@beep/repo-cli/commands/Pr/Checkout"
 * import * as Effect from "effect/Effect"
 *
 * const git = Git.makeTest({ lsRemote: () => Effect.succeed([]) })
 * const shown = remoteShows("/repo", "origin", "refs/heads/feat/x", "abc").pipe(Effect.provideService(Git, git))
 * Effect.runSync(shown) // => false
 * ```
 *
 * @param cwd - A folder inside the checkout.
 * @param remote - The name or the URL of the remote.
 * @param ref - The full name of the ref, such as `refs/heads/feat/x`.
 * @param head - The full hash of the commit.
 * @returns Whether the remote has the ref at that commit.
 * @category utilities
 * @since 0.0.0
 */
export const remoteShows = Effect.fn("Pr.remoteShows")(function* (
  cwd: string,
  remote: string,
  ref: string,
  head: string
) {
  const git = yield* Git;
  const entries = yield* git.lsRemote(cwd, remote, { patterns: [ref] });
  return A.some(entries, (entry) => entry.ref === ref && entry.sha === head);
});
