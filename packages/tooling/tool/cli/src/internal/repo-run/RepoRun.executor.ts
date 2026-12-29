/**
 * Shared subprocess execution helpers for repository run plans.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { repoRunOutputBound, runCaptured, runCapturedStreams } from "@beep/repo-cli-kit/process/StepExec";
import { DomainError } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { attributeGhSpawn } from "./GhSpawnSink.ts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

type RepoCommandOutput = {
  readonly exitCode: number;
  readonly output: string;
  readonly truncated: boolean;
};

const runRepoCommand = (
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  env: Record<string, string | undefined> | undefined,
  tee: boolean
): Effect.Effect<
  RepoCommandOutput,
  DomainError,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
> => {
  const commandText = A.join([command, ...args], " ");
  const run = runCaptured({
    command,
    args,
    cwd,
    env,
    extendEnv: true,
    stdin: "inherit",
    source: "merge",
    bound: repoRunOutputBound,
    trim: true,
    ...(tee ? { tee: true } : {}),
  }).pipe(Effect.mapError(DomainError.newCause(`Failed to spawn ${commandText}.`)));
  // Every gh child reported here is attributed to the GitHub budget ledger; the sink is a no-op until the root binds it.
  return command === "gh" ? attributeGhSpawn(args, run) : run;
};

const makeRepoCommandCapture = (identifier: string, tee: boolean) =>
  Effect.fn(identifier)(function* (
    command: string,
    args: ReadonlyArray<string>,
    cwd: string,
    env: Record<string, string | undefined> | undefined = undefined
  ): Effect.fn.Return<
    RepoCommandOutput,
    DomainError,
    SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
  > {
    return yield* runRepoCommand(command, args, cwd, env, tee);
  });

/**
 * Execute a command and capture combined output.
 *
 * Non-zero exit codes are represented in the returned value. Spawn failures
 * remain typed operational errors.
 *
 * **Example** (Run a repo command capture)
 *
 * ```ts
 * import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun"
 *
 * const capture = runRepoCommandCapture("git", ["status", "--short"], process.cwd())
 * console.log(capture)
 * ```
 *
 * @param command - Executable name or path.
 * @param args - Command arguments.
 * @param cwd - Working directory.
 * @param env - Optional environment overrides.
 * @returns Captured output and exit code.
 * @category execution
 * @since 0.0.0
 */
export const runRepoCommandCapture = makeRepoCommandCapture("RepoRun.runRepoCommandCapture", false);

/**
 * Execute a command, stream combined output live, and retain bounded output.
 *
 * Non-zero exit codes are represented in the returned value. Spawn failures
 * remain typed operational errors.
 *
 * **Example** (Run a repo command streaming capture)
 *
 * ```ts
 * import { runRepoCommandStreamingCapture } from "@beep/repo-cli/test/RepoRun"
 *
 * const capture = runRepoCommandStreamingCapture("bun", ["--version"], process.cwd())
 * console.log(capture)
 * ```
 *
 * @param command - Executable name or path.
 * @param args - Command arguments.
 * @param cwd - Working directory.
 * @param env - Optional environment overrides.
 * @returns Captured output and exit code.
 * @category execution
 * @since 0.0.0
 */
export const runRepoCommandStreamingCapture = makeRepoCommandCapture("RepoRun.runRepoCommandStreamingCapture", true);

type RepoCommandSplitOutput = RepoCommandOutput & {
  readonly stdout: string;
  readonly stderr: string;
};

// What a failed run said, in the order a reader expects it: whatever stdout
// carried (a `gh api` error body) and then the stderr error line.
const splitOutputText = (stdout: string, stderr: string): string =>
  A.join(A.filter([stdout, stderr], Str.isNonEmpty), "\n");

/**
 * Execute a command with stdout and stderr captured apart, for a reader that
 * parses the command's stdout.
 *
 * Non-zero exit codes are represented in the returned value. Spawn failures
 * remain typed operational errors.
 *
 * **Details**
 *
 * `output` is stdout alone on a zero exit and the text of both streams, stdout
 * first, otherwise; `stdout` and `stderr` are each trimmed. A tool may write
 * advice to stderr on a clean run (gh 2.105.0 prints a multi-line `hint:` after
 * `gh pr view` whenever `AI_AGENT` or `CLAUDECODE` is set), and the merged
 * {@link runRepoCommandCapture} hands that text to the parser beside the JSON.
 * A failed run's error line, which gh writes to stderr, still reaches `output`.
 * `truncated` reports that either stream hit the repo-run bound, applied to
 * each stream.
 *
 * **Example** (Read a pull request's JSON without stderr advice)
 *
 * ```ts
 * import { runRepoCommandCaptureSplit } from "@beep/repo-cli/test/RepoRun"
 *
 * const capture = runRepoCommandCaptureSplit("gh", ["pr", "view", "--json", "number"], process.cwd())
 * console.log(capture)
 * ```
 *
 * @param command - Executable name or path.
 * @param args - Command arguments.
 * @param cwd - Working directory.
 * @param env - Optional environment overrides.
 * @returns Parser-facing output, both streams, exit code and truncation flag.
 * @category execution
 * @since 0.0.0
 */
export const runRepoCommandCaptureSplit = Effect.fn("RepoRun.runRepoCommandCaptureSplit")(function* (
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  env: Record<string, string | undefined> | undefined = undefined
): Effect.fn.Return<
  RepoCommandSplitOutput,
  DomainError,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner
> {
  const run = runCapturedStreams({
    command,
    args,
    cwd,
    env,
    extendEnv: true,
    stdin: "inherit",
    bound: repoRunOutputBound,
    trim: true,
  }).pipe(Effect.mapError(DomainError.newCause(`Failed to spawn ${A.join([command, ...args], " ")}.`)));
  // Attributed to the GitHub budget ledger exactly as the merged capture's gh children are.
  const { exitCode, stdout, stderr, truncated } = yield* command === "gh" ? attributeGhSpawn(args, run) : run;
  return {
    exitCode,
    output: exitCode === 0 ? stdout : splitOutputText(stdout, stderr),
    stdout,
    stderr,
    truncated,
  };
});
