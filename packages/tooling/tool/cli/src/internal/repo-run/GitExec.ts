/**
 * Shared git subprocess helpers for the repo CLI.
 *
 * Typed readers use the Git service.
 * {@link adaptGitKitError} folds the kit's typed
 * errors back through the caller's adapter so no call site changes shape
 * (repo-cli-gh-git-consolidation W1a, SPEC D-08).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { dual, flow } from "effect/Function"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as P from "effect/Predicate"
import * as Str from "effect/String"

import type { GitCommandError, NotARepositoryError, UnknownRefError } from "@beep/git/Git"
import { Git } from "@beep/git/Git"
import type { GitInvocation } from "@beep/git/GitCommand"
import { GitCommand } from "@beep/git/GitCommand"
import { formatCommandLine } from "@beep/repo-cli-kit/process/StepExec"

/**
 * Maps a git subprocess failure onto a command group's own error type.
 *
 * **Details**
 *
 * Leaving `onTruncated` as `O.none()` means bounded output is accepted silently; supplying a handler
 * turns truncation into a failure, which is what a caller that must see complete output wants.
 *
 * **Example** (Adapt git failures to a command group's error)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import type { GitCommandErrorAdapter } from "@beep/repo-cli/test/RepoRun"
 *
 * const adapter: GitCommandErrorAdapter<Error> = {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`Failed to start ${commandLine}`, { cause }),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * }
 *
 * const failure = new Error("Git unavailable")
 * console.log(adapter.onSpawnFailure("git status")(failure).cause === failure) // true
 * console.log(O.isNone(adapter.onTruncated)) // true
 * ```
 *
 * @category models
 */
export type GitCommandErrorAdapter<E> = {
  readonly onSpawnFailure: (commandLine: string) => (cause: unknown) => E
  readonly onNonZeroExit: (input: {
    readonly commandLine: string
    readonly exitCode: number
    readonly output: string
  }) => E
  readonly onTruncated: O.Option<(commandLine: string) => E>
}

/**
 * The errors a `@beep/git` member can fail with; {@link adaptGitKitError} folds every one of them.
 *
 * @category models
 */
export type GitKitError = GitCommandError | NotARepositoryError | UnknownRefError

const isGitKitError = (value: unknown): value is GitKitError =>
  P.isTagged("GitCommandError")(value) ||
  P.isTagged("UnknownRefError")(value) ||
  P.isTagged("NotARepositoryError")(value)

const isUnparseableOutput = (failure: GitCommandError): boolean =>
  O.exists(O.fromUndefinedOr(failure.detail), Str.startsWith("unparseable"))

/**
 * Folds a `@beep/git` failure through a command group's {@link GitCommandErrorAdapter}.
 *
 * **Details**
 *
 * The typed readers in this module run through the `Git` service but keep the adapter contract their
 * callers already satisfy, so one fold maps the kit's errors onto the adapter's three hooks:
 *
 * - a `GitCommandError` of kind `"truncated"` is `onTruncated` when the adapter sets it, otherwise
 *   `onNonZeroExit` with exit code 1 and the kit's `detail` as the output (the bounded capture it
 *   replaces had no separate signal for a caller that accepts truncation silently);
 * - a `GitCommandError` whose `detail` starts with `unparseable` (the kit's fail-closed parsers) is
 *   `onMalformed` when the reader supplies one;
 * - any other `GitCommandError` carrying an `exitCode` is `onNonZeroExit` with that code and the kit's
 *   stderr as the output;
 * - a `GitCommandError` without an `exitCode` (a spawn failure, a timeout or a pre-spawn refusal of an
 *   option-like argument) is `onSpawnFailure`, with the error itself as the cause;
 * - `UnknownRefError` and `NotARepositoryError` are `onNonZeroExit` with exit code 128, git's own code
 *   for both, and the typed error's message as the output.
 *
 * `commandLine` is `git` plus the invocation's redacted argv, so the adapter sees the argv the kit ran
 * rather than the argv the pre-W1a reader used to run.
 *
 * - `invocation` — The kit invocation the member ran, for the redacted command line.
 * - `adapter` — Error adapter for the calling command group.
 * - `onMalformed` — Where a reader parses output, the error for a kit parser refusal.
 * - Result — The adapter's error for one kit failure.
 *
 * **Example** (Fold an unknown ref onto a command group's error)
 *
 * ```ts
 * import { GitCommand } from "@beep/git/GitCommand"
 * import { UnknownRefError } from "@beep/git/Git"
 * import { adaptGitKitError } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * const fold = adaptGitKitError(GitCommand.revParse("nope", { peel: "commit" }), {
 *   onSpawnFailure: (commandLine) => () => `spawn ${commandLine}`,
 *   onNonZeroExit: ({ exitCode, output }) => `exit ${exitCode}: ${output}`,
 *   onTruncated: O.none()
 * })
 *
 * console.log(fold(UnknownRefError.make({ ref: "nope", cwd: "/repo" }))) // "exit 128: unknown ref 'nope' in /repo"
 * ```
 *
 * @category execution
 */
export const adaptGitKitError: {
  <E>(
    error: GitKitError,
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed?: O.Option<() => E>
  ): E
  <E>(
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed?: O.Option<() => E>
  ): (error: GitKitError) => E
} = dual(
  (args) => isGitKitError(args[0]),
  <E>(
    error: GitKitError,
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed: O.Option<() => E> = O.none()
  ): E => {
    const commandLine = formatCommandLine("git", invocation.redactedArgs)
    if (!P.isTagged("GitCommandError")(error)) {
      return adapter.onNonZeroExit({ commandLine, exitCode: 128, output: error.message })
    }
    if (error.kind === "truncated") {
      return O.match(adapter.onTruncated, {
        onNone: () =>
          adapter.onNonZeroExit({
            commandLine,
            exitCode: 1,
            output: O.getOrElse(O.fromUndefinedOr(error.detail), () => "")
          }),
        onSome: (toError) => toError(commandLine)
      })
    }
    if (O.isSome(onMalformed) && isUnparseableOutput(error)) {
      return onMalformed.value()
    }
    return O.match(O.fromUndefinedOr(error.exitCode), {
      onNone: () => adapter.onSpawnFailure(commandLine)(error),
      onSome: (exitCode) => adapter.onNonZeroExit({ commandLine, exitCode, output: error.stderr })
    })
  }
)

/**
 * Filters empties, dedupes, and sorts a path list into a stable canonical order.
 *
 * **Example** (Canonicalize a noisy path list)
 *
 * ```ts
 * import { sortedUniquePaths } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(sortedUniquePaths(["src/z.ts", "src/a.ts", "src/a.ts", ""]))
 * // [ "src/a.ts", "src/z.ts" ]
 * ```
 *
 * @category parsing
 */
export const sortedUniquePaths: (paths: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.filter(Str.isNonEmpty),
  A.dedupe,
  A.sort(Order.String)
)

/**
 * Resolve a ref to a verified commit without allowing option reinterpretation.
 *
 * **Details**
 *
 * Runs `Git.revParse(cwd, ref, { peel: "commit" })`
 * (`rev-parse --verify --end-of-options <ref>^{commit}`); an unknown ref reaches the adapter as a 128 exit whose output is the kit's
 * `unknown ref` message, and an option-like ref is refused before any spawn (`onSpawnFailure`).
 *
 * **Example** (Prepare a commit lookup)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { resolveGitCommit } from "@beep/repo-cli/test/RepoRun"
 *
 * const lookup = resolveGitCommit(".", "HEAD", {
 *   onSpawnFailure: (command) => (cause) => new Error(command, { cause }),
 *   onNonZeroExit: ({ output }) => new Error(output),
 *   onTruncated: O.none()
 * })
 * console.log(Effect.isEffect(lookup)) // true
 * ```
 *
 * @category execution
 */
export const resolveGitCommit = Effect.fn("GitExec.resolveGitCommit")(function* <E>(
  cwd: string,
  ref: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git
  return yield* git
    .revParse(cwd, ref, { peel: "commit" })
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.revParse(ref, { peel: "commit" }), adapter)))
})

/**
 * Resolve the merge base of two refs without allowing option reinterpretation.
 *
 * **Details**
 *
 * Runs `Git.mergeBase(cwd, leftRef, rightRef)`, which keeps the loud contract every caller relies
 * on: two refs with no common ancestor fail through `onNonZeroExit` with git's silent exit 1, and an
 * option-like ref is refused before any spawn instead of being shielded by `--`.
 *
 * **Example** (Prepare a common ancestor lookup)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { resolveGitMergeBase } from "@beep/repo-cli/test/RepoRun"
 *
 * const lookup = resolveGitMergeBase(".", "main", "HEAD", {
 *   onSpawnFailure: (command) => (cause) => new Error(command, { cause }),
 *   onNonZeroExit: ({ output }) => new Error(output),
 *   onTruncated: O.none()
 * })
 * console.log(Effect.isEffect(lookup)) // true
 * ```
 *
 * @category execution
 */
export const resolveGitMergeBase = Effect.fn("GitExec.resolveGitMergeBase")(function* <E>(
  cwd: string,
  leftRef: string,
  rightRef: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git
  return yield* git
    .mergeBase(cwd, leftRef, rightRef)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.mergeBase(leftRef, rightRef), adapter)))
})

/**
 * Collects untracked path names via `Git.untrackedFiles` (`git ls-files --others --exclude-standard -z --full-name`).
 *
 * **Details**
 *
 * `--exclude-standard` applies the repository's ignore rules, so ignored build output never enters
 * the dirty-path union.
 *
 * - `cwd` — Working directory.
 * - `adapter` — Error adapter for the calling command group.
 * - Result — Sorted, unique untracked paths.
 *
 * **Example** (Read the untracked path set)
 *
 * ```ts
 * import { collectUntrackedPaths } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const untracked = collectUntrackedPaths(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`Failed to start ${commandLine}`, { cause }),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(untracked)) // true
 * ```
 *
 * @category changed-files
 */
export const collectUntrackedPaths = Effect.fn("GitExec.collectUntrackedPaths")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<ReadonlyArray<string>, E, Git> {
  const git = yield* Git
  const paths = yield* git
    .untrackedFiles(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.untrackedFiles(), adapter)))
  return sortedUniquePaths(paths)
})

/**
 * How {@link currentBranch} reads the checked-out branch name.
 *
 * @category models
 */
export type CurrentBranchRef = "abbrev-ref" | "show-current"

/**
 * Reads the current branch name.
 *
 * **Details**
 *
 * `"abbrev-ref"` runs `Git.currentBranch` (`git rev-parse --abbrev-ref HEAD`), restoring the
 * literal `HEAD` the kit degrades to `Option.none` on a detached HEAD; `"show-current"` runs
 * `Git.currentBranch(cwd, { mode: "show-current" })` (`git branch --show-current`). Both forms are
 * kept because they differ on a detached HEAD: the former reports `HEAD`, the latter reports an
 * empty string.
 *
 * - `cwd` — Working directory.
 * - `adapter` — Error adapter for the calling command group.
 * - `ref` — Which git incantation to read the branch with.
 * - Result — The current branch name on a zero exit.
 *
 * **Example** (Read the checked-out branch)
 *
 * ```ts
 * import { currentBranch } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const branch = currentBranch(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`Failed to start ${commandLine}`, { cause }),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(branch)) // true
 * ```
 *
 * @category execution
 */
export const currentBranch = Effect.fn("GitExec.currentBranch")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>,
  ref: CurrentBranchRef = "abbrev-ref"
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git
  if (ref === "show-current") {
    const shown = yield* git
      .currentBranch(cwd, { mode: "show-current" })
      .pipe(Effect.mapError(adaptGitKitError(GitCommand.currentBranch("show-current"), adapter)))
    return O.getOrElse(shown, () => "")
  }
  const branch = yield* git
    .currentBranch(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.currentBranch(), adapter)))
  return O.getOrElse(branch, () => "HEAD")
})

const ORIGIN_REMOTE = "origin"
const ORIGIN_MAIN_REFSPEC = "main:refs/remotes/origin/main"

/**
 * Refreshes `origin/main`, unshallowing the clone first when needed.
 *
 * **Details**
 *
 * Runs `Git.isShallow` (`git rev-parse --is-shallow-repository`), then a conditional
 * `Git.fetchUnshallow` (`git fetch --unshallow origin`), then `Git.fetch`
 * (`git fetch origin main:refs/remotes/origin/main`). The kit's fetch argv carries no `--quiet`, so fetch progress
 * reaches stderr where the pre-W1a reader silenced it. The unshallow step is what makes merge-base
 * resolution reliable on a CI clone.
 *
 * - `cwd` — Working directory.
 * - `adapter` — Error adapter for the calling command group.
 * - Fetches from `origin` and updates the local `origin/main` remote-tracking ref.
 *
 * **Example** (Refresh the base ref before a range diff)
 *
 * ```ts
 * import { ensureOriginMain } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const refreshed = ensureOriginMain(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`Failed to start ${commandLine}`, { cause }),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(refreshed)) // true
 * ```
 *
 * @category execution
 */
export const ensureOriginMain = Effect.fn("GitExec.ensureOriginMain")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<void, E, Git> {
  const git = yield* Git
  const shallow = yield* git.isShallow(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.isShallow(), adapter)))
  if (shallow) {
    yield* git
      .fetchUnshallow(cwd, { remote: ORIGIN_REMOTE })
      .pipe(Effect.mapError(adaptGitKitError(GitCommand.fetchUnshallow(ORIGIN_REMOTE), adapter)))
  }
  yield* git
    .fetch(cwd, { remote: ORIGIN_REMOTE, ref: ORIGIN_MAIN_REFSPEC })
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.fetch(ORIGIN_REMOTE, ORIGIN_MAIN_REFSPEC), adapter)))
})
