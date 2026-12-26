/**
 * Shared git subprocess helpers for the repo CLI, built on {@link runCaptured}.
 *
 * The command groups each grew their own `git` wrappers: a bounded merged
 * capture (yeet, worktree), an unbounded stdout-only line reader (package
 * verify, docgen), NUL-delimited path parsing, changed-files collectors, branch
 * reads, and origin-branch refname validation. This module hosts them once.
 *
 * Because every group keeps its own tagged error type — and its own exit /
 * truncation message wording — the runners take a {@link GitCommandErrorAdapter}
 * rather than picking an error type. Spawn failures, nonzero exits, and (opt-in)
 * truncation each route through the adapter, so a call site migrates onto these
 * helpers without changing the error it surfaces.
 *
 * Two layers live here. The generic argv runners (`runGitOutput`, `runGitPathList`,
 * `runGitLines`, `runGitRawOutput`, `runGitFoldedStdout`) are repo-cli's bounded child-process owner for
 * arbitrary git argv. The typed readers (`resolveGitCommit`, `resolveGitMergeBase`,
 * `readGitRenames`, the `collect*Paths` trio, `currentBranch`'s
 * `abbrev-ref` mode and `ensureOriginMain`) each map to one `@beep/git` member and
 * run through the `Git` service; {@link adaptGitKitError} folds the kit's typed
 * errors back through the caller's adapter so no call site changes shape
 * (repo-cli-gh-git-consolidation W1a, SPEC D-08).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import { formatCommandLine, runFoldedStdout } from "@beep/repo-cli-kit/process/StepExec";
import { isOptionLike } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { GitCommandError, NameStatusEntry, NotARepositoryError, UnknownRefError } from "@beep/git/Git";
import type { GitInvocation } from "@beep/git/GitCommand";
import type { RunFoldedStdoutOptions } from "@beep/repo-cli-kit/process/StepExec";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliId.create("internal/repo-run/GitExec");

/** One rename from `git diff --name-status -z --find-renames`. @category models @since 0.0.0 */
export class GitRenameEntry extends S.Opaque<GitRenameEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    sourcePath: S.String,
    targetPath: S.String,
    score: S.Natural,
  }).pipe(
    $I.annoteSchema("GitRenameEntry", {
      description: "Rename source, target, and similarity score parsed from Git's NUL-delimited output.",
    })
  )
) {}

/** Git only reports rename similarity inside `[50, 100]`; the old parser refused anything else, so this does too. */
const isRenameScore = (score: number): boolean => score >= 50 && score <= 100;

/**
 * The `GitRenameEntry` view of one kit `NameStatusEntry`: `None` for every non-rename row (copies
 * included), `Some(None)` for a rename whose source path or in-band score is missing (the kit
 * carries `score` only when git printed digits), and `Some(Some(entry))` for a well-formed rename.
 */
const gitRenameEntryFromNameStatus = (entry: NameStatusEntry): O.Option<O.Option<GitRenameEntry>> =>
  entry.status === "renamed"
    ? O.some(
        O.map(
          O.all({
            sourcePath: O.fromUndefinedOr(entry.oldPath),
            score: O.filter(O.fromUndefinedOr(entry.score), isRenameScore),
          }),
          ({ sourcePath, score }) =>
            GitRenameEntry.make({ sourcePath, targetPath: entry.path, score: S.Natural.make(score) })
        )
      )
    : O.none();

/** Rename rows of one kit name-status listing, or `None` when a rename row is malformed. */
const gitRenameEntriesFromNameStatus = (
  entries: ReadonlyArray<NameStatusEntry>
): O.Option<ReadonlyArray<GitRenameEntry>> => O.all(A.getSomes(A.map(entries, gitRenameEntryFromNameStatus)));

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
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`spawn ${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * }
 *
 * console.log(O.isNone(adapter.onTruncated)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GitCommandErrorAdapter<E> = {
  readonly onSpawnFailure: (commandLine: string) => (cause: unknown) => E;
  readonly onNonZeroExit: (input: {
    readonly commandLine: string;
    readonly exitCode: number;
    readonly output: string;
  }) => E;
  readonly onTruncated: O.Option<(commandLine: string) => E>;
};

/**
 * The errors a `@beep/git` member can fail with; {@link adaptGitKitError} folds every one of them.
 *
 * @category models
 * @since 0.0.0
 */
export type GitKitError = GitCommandError | NotARepositoryError | UnknownRefError;

/** Whether a value is one of the kit's typed git errors (the dual's data-first discriminator). */
const isGitKitError = (value: unknown): value is GitKitError =>
  P.isTagged("GitCommandError")(value) ||
  P.isTagged("UnknownRefError")(value) ||
  P.isTagged("NotARepositoryError")(value);

/** A kit parser refusal: `detail` reads `unparseable <what> output: <reason>` after a zero-exit run. */
const isUnparseableOutput = (failure: GitCommandError): boolean =>
  O.exists(O.fromUndefinedOr(failure.detail), Str.startsWith("unparseable"));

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
 * @param invocation - The kit invocation the member ran, for the redacted command line.
 * @param adapter - Error adapter for the calling command group.
 * @param onMalformed - Where a reader parses output, the error for a kit parser refusal.
 * @returns The adapter's error for one kit failure.
 * @category execution
 * @since 0.0.0
 */
export const adaptGitKitError: {
  <E>(
    error: GitKitError,
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed?: O.Option<() => E>
  ): E;
  <E>(
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed?: O.Option<() => E>
  ): (error: GitKitError) => E;
} = dual(
  (args) => isGitKitError(args[0]),
  <E>(
    error: GitKitError,
    invocation: GitInvocation,
    adapter: GitCommandErrorAdapter<E>,
    onMalformed: O.Option<() => E> = O.none()
  ): E => {
    const commandLine = formatCommandLine("git", invocation.redactedArgs);
    if (!P.isTagged("GitCommandError")(error)) {
      return adapter.onNonZeroExit({ commandLine, exitCode: 128, output: error.message });
    }
    if (error.kind === "truncated") {
      return O.match(adapter.onTruncated, {
        onNone: () =>
          adapter.onNonZeroExit({
            commandLine,
            exitCode: 1,
            output: O.getOrElse(O.fromUndefinedOr(error.detail), () => ""),
          }),
        onSome: (toError) => toError(commandLine),
      });
    }
    if (O.isSome(onMalformed) && isUnparseableOutput(error)) {
      return onMalformed.value();
    }
    return O.match(O.fromUndefinedOr(error.exitCode), {
      onNone: () => adapter.onSpawnFailure(commandLine)(error),
      onSome: (exitCode) => adapter.onNonZeroExit({ commandLine, exitCode, output: error.stderr }),
    });
  }
);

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
 * @since 0.0.0
 */
export const sortedUniquePaths: (paths: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.filter(Str.isNonEmpty),
  A.dedupe,
  A.sort(Order.String)
);

/**
 * Parses NUL-delimited (`-z`) git path output into sorted, unique paths.
 *
 * **Details**
 *
 * NUL delimiting is what makes paths containing spaces or quotes survive intact, so every path
 * reader in this module asks git for `-z` output rather than newline-separated names.
 *
 * **Example** (Read a NUL-delimited path list)
 *
 * ```ts
 * import { gitPathListFromNulOutput } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(gitPathListFromNulOutput("src/z.ts\0src/a.ts\0src/a.ts\0"))
 * // [ "src/a.ts", "src/z.ts" ]
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const gitPathListFromNulOutput: (output: string) => ReadonlyArray<string> = flow(
  Str.split("\0"),
  sortedUniquePaths
);

/**
 * Runs a git command and folds its stdout while it streams instead of capturing it.
 *
 * **Details**
 *
 * For output that can exceed any capture bound but is only needed reduced, such as a digest of a
 * whole diff. stdout never enters a buffer, so no truncation is possible and `adapter.onTruncated`
 * is never consulted; stderr is bounded and used only for the nonzero-exit message.
 *
 * **Example** (Count diff bytes without capturing them)
 *
 * ```ts
 * import { runGitFoldedStdout } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import * as Stream from "effect/Stream"
 *
 * const size = runGitFoldedStdout(
 *   process.cwd(),
 *   ["diff", "HEAD~1", "HEAD"],
 *   {
 *     onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *     onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *     onTruncated: O.none()
 *   },
 *   (stdout) =>
 *     stdout.pipe(
 *       Stream.runFold(() => 0, (total: number, chunk: Uint8Array) => total + chunk.length),
 *       Effect.map(String)
 *     )
 * )
 *
 * console.log(Effect.isEffect(size)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param args - Git arguments, excluding the `git` executable.
 * @param adapter - Error adapter for the calling command group.
 * @param fold - Reduces the streamed stdout bytes to one value.
 * @returns The folded value on a zero exit.
 * @category execution
 * @since 0.0.0
 */
export const runGitFoldedStdout = Effect.fn("GitExec.runGitFoldedStdout")(function* <E>(
  cwd: string,
  args: ReadonlyArray<string>,
  adapter: GitCommandErrorAdapter<E>,
  fold: RunFoldedStdoutOptions["fold"]
): Effect.fn.Return<string, E, SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner> {
  const commandLine = formatCommandLine("git", args);
  // owner: owner: GitExec's generic argv runners are repo-cli's bounded child-process owner for arbitrary git
  // argv (module header).
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: owner, reason above
  const folded = yield* runFoldedStdout({ command: "git", args, cwd, extendEnv: true, stdin: "ignore", fold }).pipe(
    Effect.mapError(adapter.onSpawnFailure(commandLine))
  );
  if (folded.exitCode !== 0) {
    return yield* Effect.fail(adapter.onNonZeroExit({ commandLine, exitCode: folded.exitCode, output: folded.stderr }));
  }
  return folded.value;
});

/**
 * Resolve a ref to a verified commit without allowing option reinterpretation.
 *
 * **Details**
 *
 * Runs `Git.revParse(cwd, ref, { peel: "commit" })` (`rev-parse --verify --end-of-options
 * <ref>^{commit}`); an unknown ref reaches the adapter as a 128 exit whose output is the kit's
 * `unknown ref` message, and an option-like ref is refused before any spawn (`onSpawnFailure`).
 *
 * @category execution
 * @since 0.0.0
 */
export const resolveGitCommit = Effect.fn("GitExec.resolveGitCommit")(function* <E>(
  cwd: string,
  ref: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git;
  return yield* git
    .revParse(cwd, ref, { peel: "commit" })
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.revParse(ref, { peel: "commit" }), adapter)));
});

/**
 * Resolve the merge base of two refs without allowing option reinterpretation.
 *
 * **Details**
 *
 * Runs `Git.mergeBase(cwd, leftRef, rightRef)`, which keeps the loud contract every caller relies
 * on: two refs with no common ancestor fail through `onNonZeroExit` with git's silent exit 1, and an
 * option-like ref is refused before any spawn instead of being shielded by `--`.
 *
 * @category execution
 * @since 0.0.0
 */
export const resolveGitMergeBase = Effect.fn("GitExec.resolveGitMergeBase")(function* <E>(
  cwd: string,
  leftRef: string,
  rightRef: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git;
  return yield* git
    .mergeBase(cwd, leftRef, rightRef)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.mergeBase(leftRef, rightRef), adapter)));
});

/**
 * Read and strictly parse the rename table for one paired diff and path scope.
 *
 * **Details**
 *
 * Runs `Git.nameStatus(cwd, { base, head, findRenames: 50, pathspec })` (`diff --name-status -z
 * --no-relative --find-renames=50% <base>...<head> -- <pathspec>`) and keeps the renamed rows as
 * {@link GitRenameEntry}; copies and every other status are consumed and ignored. A rename row
 * without its source path or an in-band similarity score, like output the kit's parser refuses, is
 * `onMalformed()`.
 *
 * **Gotchas**
 *
 * The kit diffs the merge-base range (`base...head`), where the pre-W1a reader diffed `base head`
 * directly. The two agree whenever `base` is an ancestor of `head`, which holds for every caller that
 * passes a merge base; a `base` on a diverged branch now diffs from the fork point instead.
 *
 * @category execution
 * @since 0.0.0
 */
export const readGitRenames = Effect.fn("GitExec.readGitRenames")(function* <E>(
  cwd: string,
  baseCommit: string,
  headCommit: string,
  pathspec: ReadonlyArray<string>,
  adapter: GitCommandErrorAdapter<E>,
  onMalformed: () => E
): Effect.fn.Return<ReadonlyArray<GitRenameEntry>, E, Git> {
  const git = yield* Git;
  const entries = yield* git
    .nameStatus(cwd, { base: baseCommit, head: headCommit, findRenames: 50, pathspec })
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.nameStatus(baseCommit, headCommit, false, { findRenames: 50, pathspec }),
          adapter,
          O.some(onMalformed)
        )
      )
    );
  return yield* Effect.fromOption(gitRenameEntriesFromNameStatus(entries), () => onMalformed());
});

/**
 * Collects staged path names via `Git.stagedChanges` (`git diff --name-only -z --no-relative --cached`).
 *
 * **Example** (Read the staged path set)
 *
 * ```ts
 * import { collectStagedPaths } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const staged = collectStagedPaths(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(staged)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param adapter - Error adapter for the calling command group.
 * @returns Sorted, unique staged paths.
 * @category changed-files
 * @since 0.0.0
 */
export const collectStagedPaths = Effect.fn("GitExec.collectStagedPaths")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<ReadonlyArray<string>, E, Git> {
  const git = yield* Git;
  const paths = yield* git
    .stagedChanges(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.stagedChanges(), adapter)));
  return sortedUniquePaths(paths);
});

/**
 * Collects unstaged tracked path names via `Git.unstagedChanges` (`git diff --name-only -z --no-relative`).
 *
 * **Example** (Read the unstaged tracked path set)
 *
 * ```ts
 * import { collectUnstagedPaths } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const unstaged = collectUnstagedPaths(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(unstaged)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param adapter - Error adapter for the calling command group.
 * @returns Sorted, unique unstaged tracked paths.
 * @category changed-files
 * @since 0.0.0
 */
export const collectUnstagedPaths = Effect.fn("GitExec.collectUnstagedPaths")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<ReadonlyArray<string>, E, Git> {
  const git = yield* Git;
  const paths = yield* git
    .unstagedChanges(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.unstagedChanges(), adapter)));
  return sortedUniquePaths(paths);
});

/**
 * Collects untracked path names via `Git.untrackedFiles` (`git ls-files --others --exclude-standard -z --full-name`).
 *
 * **Details**
 *
 * `--exclude-standard` applies the repository's ignore rules, so ignored build output never enters
 * the dirty-path union.
 *
 * **Example** (Read the untracked path set)
 *
 * ```ts
 * import { collectUntrackedPaths } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const untracked = collectUntrackedPaths(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(untracked)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param adapter - Error adapter for the calling command group.
 * @returns Sorted, unique untracked paths.
 * @category changed-files
 * @since 0.0.0
 */
export const collectUntrackedPaths = Effect.fn("GitExec.collectUntrackedPaths")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<ReadonlyArray<string>, E, Git> {
  const git = yield* Git;
  const paths = yield* git
    .untrackedFiles(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.untrackedFiles(), adapter)));
  return sortedUniquePaths(paths);
});

/**
 * How {@link currentBranch} reads the checked-out branch name.
 *
 * @category models
 * @since 0.0.0
 */
export type CurrentBranchRef = "abbrev-ref" | "show-current";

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
 * **Example** (Read the checked-out branch)
 *
 * ```ts
 * import { currentBranch } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const branch = currentBranch(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(branch)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param adapter - Error adapter for the calling command group.
 * @param ref - Which git incantation to read the branch with.
 * @returns The current branch name on a zero exit.
 * @category execution
 * @since 0.0.0
 */
export const currentBranch = Effect.fn("GitExec.currentBranch")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>,
  ref: CurrentBranchRef = "abbrev-ref"
): Effect.fn.Return<string, E, Git> {
  const git = yield* Git;
  if (ref === "show-current") {
    // `Git.currentBranch({ mode: "show-current" })` is `None` on a detached HEAD, where `branch --show-current`
    // printed an empty line (X1, SPEC D-21).
    const shown = yield* git
      .currentBranch(cwd, { mode: "show-current" })
      .pipe(Effect.mapError(adaptGitKitError(GitCommand.currentBranch("show-current"), adapter)));
    return O.getOrElse(shown, () => "");
  }
  const branch = yield* git
    .currentBranch(cwd)
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.currentBranch(), adapter)));
  return O.getOrElse(branch, () => "HEAD");
});

const ORIGIN_REMOTE = "origin";
const ORIGIN_MAIN_REFSPEC = "main:refs/remotes/origin/main";

/**
 * Refreshes `origin/main`, unshallowing the clone first when needed.
 *
 * **Details**
 *
 * Runs `Git.isShallow` (`git rev-parse --is-shallow-repository`), then a conditional
 * `Git.fetchUnshallow` (`git fetch --unshallow origin`), then `Git.fetch` (`git fetch origin
 * main:refs/remotes/origin/main`). The kit's fetch argv carries no `--quiet`, so fetch progress
 * reaches stderr where the pre-W1a reader silenced it. The unshallow step is what makes merge-base
 * resolution reliable on a CI clone.
 *
 * **Example** (Refresh the base ref before a range diff)
 *
 * ```ts
 * import { ensureOriginMain } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const refreshed = ensureOriginMain(process.cwd(), {
 *   onSpawnFailure: (commandLine) => (cause) => new Error(`${commandLine}: ${String(cause)}`),
 *   onNonZeroExit: ({ commandLine, exitCode }) => new Error(`${commandLine} exit ${exitCode}`),
 *   onTruncated: O.none()
 * })
 *
 * console.log(Effect.isEffect(refreshed)) // true
 * ```
 *
 * @param cwd - Working directory.
 * @param adapter - Error adapter for the calling command group.
 * @effects Fetches from `origin` and updates the local `origin/main` remote-tracking ref.
 * @category execution
 * @since 0.0.0
 */
export const ensureOriginMain = Effect.fn("GitExec.ensureOriginMain")(function* <E>(
  cwd: string,
  adapter: GitCommandErrorAdapter<E>
): Effect.fn.Return<void, E, Git> {
  const git = yield* Git;
  const shallow = yield* git.isShallow(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.isShallow(), adapter)));
  if (shallow) {
    yield* git
      .fetchUnshallow(cwd, { remote: ORIGIN_REMOTE })
      .pipe(Effect.mapError(adaptGitKitError(GitCommand.fetchUnshallow(ORIGIN_REMOTE), adapter)));
  }
  yield* git
    .fetch(cwd, { remote: ORIGIN_REMOTE, ref: ORIGIN_MAIN_REFSPEC })
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.fetch(ORIGIN_REMOTE, ORIGIN_MAIN_REFSPEC), adapter)));
});

const originRefPrefix = "origin/" as const;

// Reject any character that git refname rules forbid or that lets a branch be
// reparsed as a fetch option/refspec: control/whitespace, `:` (refspec
// separator), and the `~^?*[\` revision/glob metacharacters.
const unsafeRefnameChar = /[\s:~^?*[\]\\]/u;

/**
 * Whether a branch name is a safe plain ref under `origin/`.
 *
 * **Details**
 *
 * Option-like names, git refname metacharacters, `..`, and leading, trailing, or `.lock` violations
 * are all rejected, so a caller-supplied base ref cannot be reparsed as a fetch option or refspec.
 *
 * **Example** (Reject an option-like branch name)
 *
 * ```ts
 * import { isSafeOriginBranch } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(isSafeOriginBranch("main")) // true
 * console.log(isSafeOriginBranch("--upload-pack=x")) // false
 * ```
 *
 * @param branch - Branch name, without the `origin/` prefix.
 * @returns Whether the branch is safe to interpolate into a git refspec.
 * @category validation
 * @since 0.0.0
 */
export const isSafeOriginBranch = (branch: string): boolean =>
  Str.isNonEmpty(branch) &&
  !isOptionLike(branch) &&
  O.isNone(Str.match(unsafeRefnameChar)(branch)) &&
  !Str.includes("..")(branch) &&
  !Str.startsWith("/")(branch) &&
  !Str.endsWith("/")(branch) &&
  !Str.endsWith(".lock")(branch);

/**
 * Extracts the branch name from an `origin/<branch>` base ref.
 *
 * **Gotchas**
 *
 * This performs no safety validation; use {@link safeOriginBranchFromBase} before interpolating the
 * result into a refspec.
 *
 * **Example** (Strip the remote prefix)
 *
 * ```ts
 * import { originBranchFromBase } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrNull(originBranchFromBase("origin/main"))) // "main"
 * console.log(O.isNone(originBranchFromBase("HEAD"))) // true
 * ```
 *
 * @param base - Base ref such as `origin/main`.
 * @returns The branch name when the base is a non-empty `origin/` ref.
 * @category validation
 * @since 0.0.0
 */
export const originBranchFromBase = (base: string): O.Option<string> =>
  pipe(
    O.some(base),
    O.filter(Str.startsWith(originRefPrefix)),
    O.map(Str.replace(originRefPrefix, "")),
    O.filter(Str.isNonEmpty)
  );

/**
 * Extracts a validated safe branch name from an `origin/<branch>` base ref.
 *
 * **When to use**
 *
 * Use whenever a caller-supplied base ref will be interpolated into a fetch refspec, so an
 * option-like or metacharacter-bearing name is rejected before it reaches git.
 *
 * **Example** (Accept a plain branch and reject an unsafe one)
 *
 * ```ts
 * import { safeOriginBranchFromBase } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrNull(safeOriginBranchFromBase("origin/main"))) // "main"
 * console.log(O.isNone(safeOriginBranchFromBase("origin/--x"))) // true
 * ```
 *
 * @param base - Base ref such as `origin/main`.
 * @returns The branch name when it is an `origin/` ref that passes {@link isSafeOriginBranch}.
 * @category validation
 * @since 0.0.0
 */
export const safeOriginBranchFromBase = (base: string): O.Option<string> =>
  pipe(originBranchFromBase(base), O.filter(isSafeOriginBranch));
