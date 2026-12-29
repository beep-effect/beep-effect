/**
 * One consolidated `ChildProcess` runner for the repo CLI.
 *
 * **Details**
 *
 * Every command group previously hand-rolled its own subprocess capture loop
 * (bounded and unbounded stdout/stderr folds, must-succeed vs best-effort exit
 * handling, inherited-stdio steps). This module is the single sanctioned home
 * for that machinery. It stays deliberately behavior-preserving: the buffer
 * caps, truncation notices, stream-combination strategy, trimming, and env/cwd
 * handling that diverged across call sites are all parameters here, so a call
 * site can be migrated onto {@link runCaptured} / {@link runCapturedStreams} /
 * {@link runToExit} without changing what it emits.
 *
 * The runner never picks its own error type: it fails with the underlying
 * `PlatformError` from the spawner and leaves domain error mapping to the
 * caller (`.pipe(Effect.mapError(MyError.new(...)))`). Nonzero exit codes are
 * returned in the result, not raised — the `must-succeed` variant is
 * {@link ensureZeroExit} with a caller-supplied tagged error, and the
 * `best-effort` variant is the same result piped through `Effect.option` or
 * `Effect.orElseSucceed`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliKitId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { thunkEmptyStr } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as BunStdio from "@effect/platform-bun/BunStdio";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { PosInt } from "../schema/PosInt.ts";
import { BoundedOutput, boundedChunkReducer, emptyBoundedOutput, OutputBound, OutputRetention } from "./OutputBound.ts";
import type * as PlatformError from "effect/PlatformError";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliKitId.create("process/StepExec");

/**
 * Stdin disposition understood by the step runner.
 *
 * @category models
 * @since 0.0.0
 */
export type StepStdio = "inherit" | "pipe" | "ignore";

/**
 * Which streams {@link runCaptured} folds, and how.
 *
 * **Details**
 *
 * `"all"` folds the spawner's interleaved `handle.all` stream (used by most
 * grouped step runners). `"merge"` decodes `stdout` and `stderr` separately and
 * merges the decoded text streams (used by the repo-run executor); the two
 * differ only in where the UTF-8 decode boundary falls, so the mode is
 * preserved rather than unified. `"stdout"` folds `stdout` alone and leaves
 * `stderr` ignored (used by the git line readers).
 *
 * @category models
 * @since 0.0.0
 */
export type CaptureSource = "all" | "merge" | "stdout";

/**
 * The output bound, the bounded accumulator, its empty
 * seed and the fold step, re-exported from `@beep/repo-cli-kit/process/OutputBound`,
 * the platform-free leaf that owns them.
 *
 * @category models
 * @since 0.0.0
 */
export { BoundedOutput, boundedChunkReducer, emptyBoundedOutput, OutputBound } from "./OutputBound.ts";

/**
 * **Example** (Read a captured exit code)
 *
 * ```ts
 * import { CapturedStep } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const result = CapturedStep.make({ exitCode: 0, output: "ok", truncated: false })
 * console.log(result.exitCode)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CapturedStep extends S.Opaque<CapturedStep, { readonly brand: unique symbol }>()(
  S.Struct({
    exitCode: S.Finite,
    output: S.String,
    truncated: S.Boolean,
  }).pipe(
    $I.annoteSchema("CapturedStep", {
      description: "Combined captured subprocess result: exit code, folded output, and truncation flag.",
    })
  )
) {}

/**
 * **Example** (Read stdout without stderr noise)
 *
 * ```ts
 * import { CapturedStreams } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const result = CapturedStreams.make({ exitCode: 0, stdout: "out", stderr: "", truncated: false })
 * console.log(result.stdout)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CapturedStreams extends S.Opaque<CapturedStreams, { readonly brand: unique symbol }>()(
  S.Struct({
    exitCode: S.Finite,
    stdout: S.String,
    stderr: S.String,
    truncated: S.Boolean,
  }).pipe(
    $I.annoteSchema("CapturedStreams", {
      description:
        "Captured subprocess result with stdout and stderr kept separate, flagged when either stream hit the bound.",
    })
  )
) {}

/**
 * **Details**
 *
 * A policy names one established environment-only failure signature. When a
 * policy-carrying step fails and its captured output matches the signature,
 * the runner may rerun the failing scope standalone once and record the
 * incident as an environment flake instead of failing the group.
 *
 * **Example** (Narrow a policy literal)
 *
 * ```ts
 * import { StepFlakeQuarantinePolicy } from "@beep/repo-cli-kit/process/StepExec"
 *
 * console.log(StepFlakeQuarantinePolicy.is["ts2589-no-location"]("ts2589-no-location"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const StepFlakeQuarantinePolicy = LiteralKit(["ts2589-no-location"]).pipe(
  $I.annoteSchema("StepFlakeQuarantinePolicy", {
    description: "Named environment-only failure signature a quality step may quarantine on.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type StepFlakeQuarantinePolicy = typeof StepFlakeQuarantinePolicy.Type;

/**
 * **Details**
 *
 * This is the sanctioned home for the quality step model. Quality task
 * adapters, GitHub-check lanes, and operational helpers may still render their
 * own labels and errors, but they all describe child processes with this shape
 * so cross-group consumers do not deep-import `commands/Quality/Tasks`.
 *
 * **Example** (Plan a turbo check step)
 *
 * ```ts
 * import { QualityTaskStep } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const step = QualityTaskStep.make({
 *   label: "check",
 *   command: "bunx",
 *   args: ["turbo", "run", "check"],
 *   cwd: "/repo"
 * })
 * console.log(step.label)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityTaskStep extends S.Opaque<QualityTaskStep, { readonly brand: unique symbol }>()(
  S.Struct({
    label: S.String,
    command: S.String,
    args: S.Array(S.String),
    cwd: S.String,
    env: S.optionalKey(S.Record(S.String, S.Union([S.String, S.Undefined]))),
    useLocalEnv: S.optionalKey(S.Boolean),
    flakeQuarantine: S.optionalKey(StepFlakeQuarantinePolicy),
    captureTimeoutMillis: S.optionalKey(PosInt),
  }).pipe(
    $I.annoteSchema("QualityTaskStep", {
      description: "Planned subprocess invocation shared by repo-quality command families.",
    })
  )
) {}

/**
 * The 512 KiB repo-run output bound, retaining leading and final failure context.
 *
 * **Details**
 * The character budget is unchanged. Long command captures keep their initial
 * context and final diagnostics rather than discarding the failure footer.
 *
 * **Example** (Read the repo-run character cap)
 *
 * ```ts
 * import { repoRunOutputBound } from "@beep/repo-cli-kit/process/StepExec"
 *
 * console.log(repoRunOutputBound.maxChars)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const repoRunOutputBound = OutputBound.make({
  maxChars: 512 * 1024,
  truncatedNotice: `\n[repo-run] output truncated after ${512 * 1024} characters (middle omitted)\n`,
  retention: OutputRetention.Enum["head-tail"],
});

const QUALITY_STEP_OUTPUT_MAX_CHARS = 8 * 1024 * 1024;

/**
 * Output bound for grouped quality steps: `8 * 1024 * 1024` characters, after
 * which the capture keeps a truncation notice naming the cap.
 *
 * **Details**
 *
 * Grouped Turbo invocations fold hundreds of package tasks and the root census
 * tasks into one run, so they need far more than the single-worker budget: a
 * truncated capture would hide the Turbo footer that names the failed task.
 *
 * **Example** (Read the grouped-step character cap)
 *
 * ```ts
 * import { qualityStepOutputBound } from "@beep/repo-cli-kit/process/StepExec"
 *
 * console.log(qualityStepOutputBound.maxChars)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const qualityStepOutputBound = OutputBound.make({
  maxChars: QUALITY_STEP_OUTPUT_MAX_CHARS,
  truncatedNotice: `\n[beep-cli] output truncated after ${QUALITY_STEP_OUTPUT_MAX_CHARS} characters`,
});

/**
 * Fold a byte stream into decoded text bounded by a character cap.
 *
 * **Example** (Fold a byte stream under the repo-run bound)
 *
 * ```ts
 * import { collectBoundedText, repoRunOutputBound } from "@beep/repo-cli-kit/process/StepExec"
 * import * as Stream from "effect/Stream";
 * const fold = collectBoundedText(repoRunOutputBound)
 * console.log(fold(Stream.make(new TextEncoder().encode("hi"))))
 * ```
 *
 * @param bound - Character cap and truncation notice to enforce.
 * @returns A function folding a byte stream into a {@link BoundedOutput}.
 * @category streams
 * @since 0.0.0
 */
export const collectBoundedText =
  (bound: OutputBound) =>
  <E>(stream: Stream.Stream<Uint8Array, E>): Effect.Effect<BoundedOutput, E> =>
    stream.pipe(
      Stream.decodeText(),
      Stream.runFold(() => emptyBoundedOutput, boundedChunkReducer(bound))
    );

/**
 * Fold a byte stream into its full decoded text, unbounded.
 *
 * **Details**
 *
 * Nothing caps the accumulator, so this suits streams whose size is known to be
 * small; use {@link collectBoundedText} wherever a subprocess can emit an
 * arbitrarily large log. It is the shared replacement for the group-private
 * `collectText` helpers that were duplicated across the command groups.
 *
 * **Example** (Collect a short stream in full)
 *
 * ```ts
 * import { collectText } from "@beep/repo-cli-kit/process/StepExec"
 * import * as Stream from "effect/Stream";
 * console.log(collectText(Stream.make(new TextEncoder().encode("hi"))))
 * ```
 *
 * @param stream - Byte stream to decode and concatenate.
 * @returns Effect yielding the accumulated text.
 * @category streams
 * @since 0.0.0
 */
export const collectText = <E, R>(stream: Stream.Stream<Uint8Array, E, R>): Effect.Effect<string, E, R> =>
  stream.pipe(
    Stream.decodeText(),
    Stream.runFold(thunkEmptyStr, (acc: string, chunk) => `${acc}${chunk}`)
  );

/**
 * Render an argv as a single space-joined command line for logs and errors.
 *
 * **Example** (Render a git invocation for an error message)
 *
 * ```ts
 * import { formatCommandLine } from "@beep/repo-cli-kit/process/StepExec"
 *
 * console.log(formatCommandLine("git", ["status", "--short"]))
 * ```
 *
 * @param command - Executable name or path.
 * @param args - Command arguments.
 * @returns Space-joined command line.
 * @category formatting
 * @since 0.0.0
 */
export const formatCommandLine: {
  (command: string, args: ReadonlyArray<string>): string;
  (args: ReadonlyArray<string>): (command: string) => string;
} = dual(2, (command: string, args: ReadonlyArray<string>): string => A.join([command, ...args], " "));

type SpawnFields = {
  readonly cwd?: string | undefined;
  readonly env?: Record<string, string | undefined> | undefined;
  readonly extendEnv?: boolean | undefined;
  readonly forceKillAfter?: Duration.Input | undefined;
  readonly stdin?: StepStdio | undefined;
};

const spawnFields = (options: SpawnFields) =>
  O.getSomesStruct({
    cwd: O.fromUndefinedOr(options.cwd),
    env: O.fromUndefinedOr(options.env),
    extendEnv: O.fromUndefinedOr(options.extendEnv),
    forceKillAfter: O.fromUndefinedOr(options.forceKillAfter),
  });

const decodedText = <E>(stream: Stream.Stream<Uint8Array, E>): Stream.Stream<string, E> =>
  stream.pipe(Stream.decodeText());

const captureTextStream = (
  handle: ChildProcessSpawner.ChildProcessHandle,
  source: CaptureSource
): Stream.Stream<string, PlatformError.PlatformError> => {
  if (source === "merge") {
    return decodedText(handle.stdout).pipe(Stream.merge(decodedText(handle.stderr)));
  }
  if (source === "stdout") {
    return decodedText(handle.stdout);
  }
  return decodedText(handle.all);
};

/**
 * Defect raised when a capture pipe stays open after the child exited and its process group was
 * reaped — an escaped descendant (double-fork or `setsid` daemon) still holds the write end.
 *
 * **Example** (Inspect a capture failure)
 *
 * ```ts
 * import { CapturePipeWedgedError } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const error = CapturePipeWedgedError.make({ commandLine: "example", message: "Capture failed" })
 * console.log(error._tag) // CapturePipeWedgedError
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CapturePipeWedgedError extends S.TaggedError<CapturePipeWedgedError, { readonly brand: unique symbol }>(
  $I`CapturePipeWedgedError`
)(
  "CapturePipeWedgedError",
  {
    commandLine: S.String,
    message: S.String,
  },
  $I.annoteError<CapturePipeWedgedError>("CapturePipeWedgedError", {
    description:
      "Capture pipe still open after child exit and process-group reap; an escaped descendant holds the write end.",
  })
) {}

/**
 * Error raised when a captured command does not exit within its caller's budget.
 *
 * **Example** (Inspect a capture failure)
 *
 * ```ts
 * import { CaptureCommandTimedOutError } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const error = CaptureCommandTimedOutError.make({ commandLine: "example", message: "Capture failed" })
 * console.log(error._tag) // CaptureCommandTimedOutError
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CaptureCommandTimedOutError extends S.TaggedError<
  CaptureCommandTimedOutError,
  { readonly brand: unique symbol }
>($I`CaptureCommandTimedOutError`)(
  "CaptureCommandTimedOutError",
  {
    commandLine: S.String,
    message: S.String,
  },
  $I.annoteError<CaptureCommandTimedOutError>("CaptureCommandTimedOutError", {
    description: "Captured command exceeded its configured runtime budget and was interrupted.",
  })
) {}

// decision: capture-reaps-child-group-after-exit
const CAPTURE_DRAIN_GRACE: Duration.Input = "2 seconds";
const CAPTURE_REAP_GRACE: Duration.Input = "3 seconds";
const CAPTURE_FORCE_KILL_REAP_GRACE: Duration.Input = "1 second";
const CAPTURE_TIMEOUT_TAIL_CHARS = 2_000;

// decision: late-capture-is-a-timeout
const settleCapturedStep = (options: {
  readonly captured: BoundedOutput;
  readonly commandLine: string;
  readonly elapsed: Duration.Duration;
  readonly exitCode: number;
  readonly timeout: Duration.Input | undefined;
  readonly timeoutTail?: string;
  readonly trim: boolean | undefined;
}): Effect.Effect<CapturedStep, CaptureCommandTimedOutError> =>
  !P.isUndefined(options.timeout) &&
  Duration.isGreaterThanOrEqualTo(options.elapsed, Duration.fromInputUnsafe(options.timeout))
    ? Effect.fail(
        CaptureCommandTimedOutError.make({
          commandLine: options.commandLine,
          message: `${options.commandLine}: captured command exited ${options.exitCode} only after the ${Duration.toMillis(options.timeout)}ms deadline; tail: ${Str.slice(-CAPTURE_TIMEOUT_TAIL_CHARS)(O.getOrElse(O.fromUndefinedOr(options.timeoutTail), () => options.captured.text))}`,
        })
      )
    : Effect.succeed(
        CapturedStep.make({
          exitCode: options.exitCode,
          output: options.trim === true ? Str.trim(options.captured.text) : options.captured.text,
          truncated: options.captured.truncated,
        })
      );

const interruptTimedOutCapture = (
  handle: ChildProcessSpawner.ChildProcessHandle,
  forceKillAfter: Duration.Input
): Effect.Effect<void, never> => {
  const cleanupTimeout = Duration.sum(
    Duration.fromInputUnsafe(forceKillAfter),
    Duration.fromInputUnsafe(CAPTURE_FORCE_KILL_REAP_GRACE)
  );
  return Effect.uninterruptibleMask((restore) =>
    restore(
      Effect.ignore(
        handle
          .kill({ forceKillAfter })
          .pipe(Effect.timeoutOrElse({ duration: cleanupTimeout, orElse: () => Effect.void }))
      )
    ).pipe(Effect.ensuring(Effect.ignore(handle.unref)))
  );
};

/**
 * Test-only handle for the captured-step deadline classifier.
 *
 * **Example** (Classify an under-deadline capture)
 *
 * ```ts
 * import { BoundedOutput, settleCapturedStepForTesting } from "@beep/repo-cli-kit/process/StepExec"
 * import * as Duration from "effect/Duration"
 * import * as Effect from "effect/Effect";
 * const settled = settleCapturedStepForTesting({
 *   captured: BoundedOutput.make({ text: "", truncated: false }),
 *   commandLine: "echo ok",
 *   elapsed: Duration.millis(10),
 *   exitCode: 0,
 *   timeout: "1 second",
 *   trim: undefined,
 * })
 * console.log(Effect.isEffect(settled)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const settleCapturedStepForTesting = settleCapturedStep;

// decision: capture-reaps-child-group-after-exit
const capturePipeDeadline = (
  handle: ChildProcessSpawner.ChildProcessHandle,
  commandLine: string
): Effect.Effect<never, PlatformError.PlatformError> =>
  handle.exitCode.pipe(
    Effect.andThen(Effect.sleep(CAPTURE_DRAIN_GRACE)),
    Effect.andThen(Effect.ignore(handle.kill({ forceKillAfter: "1 second" }))),
    Effect.andThen(Effect.sleep(CAPTURE_REAP_GRACE)),
    Effect.andThen(
      Effect.die(
        CapturePipeWedgedError.make({
          commandLine,
          message: `${commandLine}: capture pipe still open after child exit and process-group reap — an escaped descendant (double-fork or setsid daemon) still holds the write end`,
        })
      )
    )
  );

const foldDecodedText = <E>(
  stream: Stream.Stream<string, E>,
  bound: OutputBound | undefined,
  tee: boolean
): Effect.Effect<BoundedOutput, E | PlatformError.PlatformError> => {
  const source = tee
    ? stream.pipe(
        Stream.tap((chunk) =>
          Stdio.Stdio.pipe(Effect.flatMap((stdio) => Stream.make(chunk).pipe(Stream.run(stdio.stdout()))))
        ),
        Stream.provide(BunStdio.layer)
      )
    : stream;
  if (bound !== undefined) {
    const append = boundedChunkReducer(bound);
    return source.pipe(
      Stream.runFold(
        () => emptyBoundedOutput,
        (state: BoundedOutput, chunk: string) => append(state, chunk)
      )
    );
  }

  return pipe(
    source,
    Stream.runFold(thunkEmptyStr, (acc: string, chunk: string) => `${acc}${chunk}`),
    Effect.map((text) => BoundedOutput.make({ text, truncated: false }))
  );
};

/**
 * Options for {@link runCaptured}.
 *
 * @category models
 * @since 0.0.0
 */
export type RunCapturedOptions = SpawnFields & {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly source?: CaptureSource | undefined;
  readonly bound?: OutputBound | undefined;
  readonly timeout?: Duration.Input | undefined;
  readonly trim?: boolean | undefined;
  readonly tee?: boolean | undefined;
};

/**
 * Captured-command options with a concurrent fail-only watchdog.
 *
 * @category models
 * @since 0.0.0
 */
export type RunCapturedWatchedOptions<E, R> = RunCapturedOptions & {
  /** External invariant monitor whose failure aborts and reaps the running child. */
  readonly abortWhen: Effect.Effect<never, E, R>;
};

/**
 * Spawn a command and capture combined stdout+stderr into one string.
 *
 * **Details**
 *
 * Nonzero exit codes are represented in the result. Spawn/stream failures
 * reach the `PlatformError` channel, while an elapsed `timeout` raises
 * {@link CaptureCommandTimedOutError}; map those operational errors at the
 * call site. Set `bound` to cap the buffer, `trim` to trim the captured text,
 * and `tee` to stream chunks to the parent stdout while capturing. A fail-only
 * `abortWhen` watchdog races the capture inside the child scope, so a watchdog
 * failure interrupts and reaps the child before reaching the caller. The
 * timeout bounds the full command lifetime, including the direct child's exit
 * signal. Stdin defaults to `"ignore"` so noninteractive capture cannot inherit
 * or leave an unread pipe accidentally.
 *
 * **Example** (Capture a trimmed git status)
 *
 * ```ts
 * import { runCaptured, repoRunOutputBound } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const captured = runCaptured({
 *   command: "git",
 *   args: ["status", "--short"],
 *   cwd: process.cwd(),
 *   source: "merge",
 *   bound: repoRunOutputBound,
 *   trim: true
 * })
 * console.log(captured)
 * ```
 *
 * @param options - Command, spawn fields, and capture configuration.
 * @returns Captured combined output, exit code, and truncation flag.
 * @category processes
 * @since 0.0.0
 */
export interface RunCaptured {
  <E, R>(
    options: RunCapturedWatchedOptions<E, R>
  ): Effect.Effect<
    CapturedStep,
    E | PlatformError.PlatformError | CaptureCommandTimedOutError,
    R | ChildProcessSpawner.ChildProcessSpawner
  >;
  (
    options: RunCapturedOptions
  ): Effect.Effect<
    CapturedStep,
    PlatformError.PlatformError | CaptureCommandTimedOutError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
}

/**
 * Runs a subprocess and captures its bounded output and exit status.
 *
 * **Details**
 *
 * A timed-out command retains the last 2,000 captured characters in its error message, including
 * output received after the normal capture bound filled. This diagnostic does not extend the
 * deadline or change process cleanup; a command that reaches its deadline still fails.
 *
 * **Example** (Capture a command result)
 *
 * ```ts
 * import { runCaptured } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const result = runCaptured({
 *   args: ["--version"],
 *   command: "git",
 *   source: "all",
 *   trim: true
 * })
 * console.log(result)
 * ```
 *
 * @category processes
 * @since 0.0.0
 */
export const runCaptured: RunCaptured = Effect.fn("StepExec.runCaptured")(function* <E, R>(
  options: RunCapturedOptions | RunCapturedWatchedOptions<E, R>
): Effect.fn.Return<
  CapturedStep,
  E | PlatformError.PlatformError | CaptureCommandTimedOutError,
  R | ChildProcessSpawner.ChildProcessSpawner
> {
  const source = options.source ?? "all";
  const commandLine = formatCommandLine(options.command, options.args);
  const timeout = options.timeout;
  const abortWhen = "abortWhen" in options ? options.abortWhen : undefined;
  const operation = Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make(options.command, [...options.args], {
        ...spawnFields(options),
        stdin: options.stdin ?? "ignore",
        stdout: "pipe",
        stderr: source === "stdout" ? "ignore" : "pipe",
      });
      const deadline = capturePipeDeadline(handle, commandLine);
      const forceKillAfter = options.forceKillAfter ?? "1 second";
      const timeoutTail = yield* Ref.make("");
      const output = captureTextStream(handle, source).pipe(Stream.interruptWhen(deadline));
      const capture = Effect.all(
        [
          foldDecodedText(
            P.isUndefined(timeout)
              ? output
              : output.pipe(
                  Stream.tap((chunk) =>
                    Ref.update(timeoutTail, (tail) => Str.slice(-CAPTURE_TIMEOUT_TAIL_CHARS)(`${tail}${chunk}`))
                  )
                ),
            options.bound,
            options.tee ?? false
          ),
          handle.exitCode,
        ],
        { concurrency: "unbounded" }
      );
      const watchedCapture = P.isUndefined(abortWhen)
        ? capture
        : Effect.raceFirst(Effect.map(capture, Result.succeed), Effect.map(Effect.flip(abortWhen), Result.fail)).pipe(
            Effect.flatMap((outcome) =>
              Result.match(outcome, {
                onSuccess: Effect.succeed,
                onFailure: (error) =>
                  interruptTimedOutCapture(handle, forceKillAfter).pipe(Effect.andThen(Effect.fail(error))),
              })
            )
          );
      const [elapsed, [captured, exitCode]] = yield* Effect.timed(
        P.isUndefined(timeout)
          ? watchedCapture
          : watchedCapture.pipe(
              Effect.timeoutOrElse({
                duration: timeout,
                orElse: () =>
                  interruptTimedOutCapture(handle, forceKillAfter).pipe(
                    Effect.andThen(Ref.get(timeoutTail)),
                    Effect.flatMap((tail) =>
                      Effect.fail(
                        CaptureCommandTimedOutError.make({
                          commandLine,
                          message: `${commandLine}: captured command did not exit within ${Duration.toMillis(timeout)}ms${Str.isNonEmpty(tail) ? `; tail: ${tail}` : ""}`,
                        })
                      )
                    )
                  ),
              })
            )
      );
      const tail = yield* Ref.get(timeoutTail);
      return yield* settleCapturedStep({
        captured,
        commandLine,
        elapsed,
        exitCode,
        timeout,
        timeoutTail: tail,
        trim: options.trim,
      });
    })
  );

  return yield* operation;
}) as RunCaptured;

/**
 * Options for {@link runCapturedStreams}.
 *
 * @category models
 * @since 0.0.0
 */
export type RunCapturedStreamsOptions = SpawnFields & {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly bound?: OutputBound | undefined;
  readonly stdoutBound?: OutputBound | undefined;
  readonly stderrBound?: OutputBound | undefined;
  readonly trim?: boolean | undefined;
};

const runPipedChild = <A>(
  options: SpawnFields & { readonly command: string; readonly args: ReadonlyArray<string> },
  collectStdout: (
    stdout: Stream.Stream<Uint8Array, PlatformError.PlatformError>
  ) => Effect.Effect<A, PlatformError.PlatformError>,
  stderrBound: OutputBound | undefined
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make(options.command, [...options.args], {
        ...spawnFields(options),
        stdin: options.stdin ?? "ignore",
        stdout: "pipe",
        stderr: "pipe",
      });
      const deadline = capturePipeDeadline(handle, formatCommandLine(options.command, options.args));
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [
          collectStdout(handle.stdout.pipe(Stream.interruptWhen(deadline))),
          foldDecodedText(decodedText(handle.stderr).pipe(Stream.interruptWhen(deadline)), stderrBound, false),
          handle.exitCode,
        ],
        { concurrency: "unbounded" }
      );
      return { stdout, stderr, exitCode };
    })
  );

/**
 * Spawn a command and capture stdout and stderr as separate strings.
 *
 * **Details**
 *
 * Used by call sites that need to keep the two streams apart (for example
 * distinct error excerpts, or structured stdout a parser reads while stderr
 * stays diagnostic). Nonzero exit codes are represented in the result, stdin
 * defaults to `"ignore"`, and `truncated` reports whether `bound` clipped
 * either stream.
 *
 * **Example** (Capture a version probe with streams kept apart)
 *
 * ```ts
 * import { runCapturedStreams } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const captured = runCapturedStreams({
 *   command: "bun",
 *   args: ["--version"],
 *   cwd: process.cwd(),
 *   extendEnv: true
 * })
 * console.log(captured)
 * ```
 *
 * @param options - Command, spawn fields, and capture configuration.
 * @returns Captured stdout, stderr, exit code, and truncation flag.
 * @category processes
 * @since 0.0.0
 */
export const runCapturedStreams = Effect.fn("StepExec.runCapturedStreams")(function* (
  options: RunCapturedStreamsOptions
): Effect.fn.Return<CapturedStreams, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> {
  const { stdout, stderr, exitCode } = yield* runPipedChild(
    options,
    (stream) => foldDecodedText(decodedText(stream), options.stdoutBound ?? options.bound, false),
    options.stderrBound ?? options.bound
  );
  return CapturedStreams.make({
    exitCode,
    stdout: options.trim === true ? Str.trim(stdout.text) : stdout.text,
    stderr: options.trim === true ? Str.trim(stderr.text) : stderr.text,
    truncated: stdout.truncated || stderr.truncated,
  });
});

/**
 * Result of {@link runFoldedStdout}: the folded stdout value beside the bounded stderr text.
 *
 * **Example** (Read a folded stdout value)
 *
 * ```ts
 * import { FoldedStdout } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const result = FoldedStdout.make({ exitCode: 0, value: "digest", stderr: "", truncated: false })
 * console.log(result.value)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FoldedStdout extends S.Opaque<FoldedStdout, { readonly brand: unique symbol }>()(
  S.Struct({
    exitCode: S.Finite,
    value: S.String,
    stderr: S.String,
    truncated: S.Boolean,
  }).pipe(
    $I.annoteSchema("FoldedStdout", {
      description:
        "Subprocess result whose stdout was folded while streaming, with bounded stderr flagged when it hit the bound.",
    })
  )
) {}

/**
 * Options for {@link runFoldedStdout}.
 *
 * @category models
 * @since 0.0.0
 */
export type RunFoldedStdoutOptions = SpawnFields & {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  /** Consumes the raw stdout bytes as they arrive and reduces them to one value. */
  readonly fold: (
    stdout: Stream.Stream<Uint8Array, PlatformError.PlatformError>
  ) => Effect.Effect<string, PlatformError.PlatformError>;
  readonly stderrBound?: OutputBound | undefined;
};

/**
 * Spawn a command and fold its stdout while it streams, never buffering it whole.
 *
 * **Details**
 *
 * For output too large for a bounded capture that the caller only needs reduced (a digest, a
 * count), the `fold` consumes stdout chunk by chunk, so memory stays at whatever the fold keeps.
 * stderr is captured separately under `stderrBound` (default {@link repoRunOutputBound}) for the
 * failure message; `truncated` reports only whether that stderr capture was clipped. Nonzero exit
 * codes are represented in the result, stdin defaults to `"ignore"`, and the same pipe deadline as
 * {@link runCapturedStreams} ends a fold whose pipe an escaped descendant holds open.
 *
 * **Example** (Count stdout bytes without buffering them)
 *
 * ```ts
 * import { runFoldedStdout } from "@beep/repo-cli-kit/process/StepExec"
 * import * as Effect from "effect/Effect"
 * import * as Stream from "effect/Stream"
 *
 * const size = runFoldedStdout({
 *   command: "git",
 *   args: ["log", "--oneline"],
 *   fold: (stdout) =>
 *     stdout.pipe(
 *       Stream.runFold(() => 0, (total: number, chunk: Uint8Array) => total + chunk.length),
 *       Effect.map(String)
 *     )
 * })
 * console.log(Effect.isEffect(size)) // true
 * ```
 *
 * @param options - Command, spawn fields, stdout fold, and stderr bound.
 * @returns The folded stdout value, bounded stderr, exit code, and stderr truncation flag.
 * @category processes
 * @since 0.0.0
 */
export const runFoldedStdout = Effect.fn("StepExec.runFoldedStdout")(function* (
  options: RunFoldedStdoutOptions
): Effect.fn.Return<FoldedStdout, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> {
  const { stdout, stderr, exitCode } = yield* runPipedChild(
    options,
    options.fold,
    options.stderrBound ?? repoRunOutputBound
  );
  return FoldedStdout.make({ exitCode, value: stdout, stderr: stderr.text, truncated: stderr.truncated });
});

/**
 * Options for {@link runToExit}.
 *
 * @category models
 * @since 0.0.0
 */
export type RunToExitOptions = Omit<SpawnFields, "forceKillAfter"> & {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly stdio: "inherit" | "ignore";
};

/**
 * Spawn a command with inherited or ignored stdio and return its exit code.
 *
 * **Details**
 *
 * The `inherited-stdio` variant: nothing is captured, output flows straight to
 * the parent (or is discarded). Stdin defaults to the selected stdio mode.
 * Nonzero exit codes are returned, not raised.
 *
 * **Example** (Run an installer with inherited stdio)
 *
 * ```ts
 * import { runToExit } from "@beep/repo-cli-kit/process/StepExec"
 *
 * const exitCode = runToExit({
 *   command: "bun",
 *   args: ["install"],
 *   cwd: process.cwd(),
 *   stdio: "inherit"
 * })
 * console.log(exitCode)
 * ```
 *
 * @param options - Command, spawn fields, and stdio disposition.
 * @returns The subprocess exit code.
 * @category processes
 * @since 0.0.0
 */
export const runToExit = Effect.fn("StepExec.runToExit")(function* (
  options: RunToExitOptions
): Effect.fn.Return<number, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make(options.command, [...options.args], {
        ...spawnFields(options),
        stdin: options.stdin ?? options.stdio,
        stdout: options.stdio,
        stderr: options.stdio,
      });
      return yield* handle.exitCode;
    })
  );
});

/**
 * Fail with a caller-supplied tagged error when a captured step exited nonzero.
 *
 * **Details**
 *
 * The `must-succeed` variant: thread a {@link CapturedStep} /
 * {@link CapturedStreams} (or any `{ exitCode }`) through this to turn a
 * nonzero exit into the command group's own error type.
 *
 * **Example** (Turn a nonzero git exit into a typed failure)
 *
 * ```ts
 * import { ensureZeroExit, runCaptured } from "@beep/repo-cli-kit/process/StepExec"
 * import * as Effect from "effect/Effect";
 * const proven = runCaptured({ command: "git", args: ["status"] }).pipe(
 *   Effect.flatMap(ensureZeroExit((exitCode) => new Error(`git failed (${exitCode})`)))
 * )
 * console.log(proven)
 * ```
 *
 * @category processes
 * @since 0.0.0
 */
export const ensureZeroExit: {
  <A extends { readonly exitCode: number }, E>(self: A, onNonZero: (exitCode: number) => E): Effect.Effect<A, E>;
  <E>(onNonZero: (exitCode: number) => E): <A extends { readonly exitCode: number }>(self: A) => Effect.Effect<A, E>;
} = dual(
  2,
  <A extends { readonly exitCode: number }, E>(self: A, onNonZero: (exitCode: number) => E): Effect.Effect<A, E> =>
    self.exitCode === 0 ? Effect.succeed(self) : Effect.fail(onNonZero(self.exitCode))
);
