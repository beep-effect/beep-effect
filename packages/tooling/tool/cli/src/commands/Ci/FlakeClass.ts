/**
 * Known flaky failure classes, read from the text of a hosted job log.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual, flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { detectNoLocationTs2589Flake } from "../Quality/internal/FlakeQuarantine.ts";
import { githubConclusion } from "./JobShape.ts";
import { replaceTestRuns } from "./TestRunLog.ts";

const $I = $RepoCliId.create("internal/github/FlakeClass");

/**
 * **Details**
 *
 * Every member is an evidence-backed class, not a guess. `ts2589-no-location`
 * is the Effect-patched native compiler counting instantiations across parallel
 * checker threads and tipping a near-ceiling package over the limit — it emits
 * `error TS2589` with no file location and never reproduces standalone.
 * `ci-timeout` is a heavy or property-based suite exceeding a runner limit that
 * it clears locally in seconds. The remaining three are shape classes shared
 * with the lane-timings collector and defined in `commands/Ci/JobShape`:
 * `setup-5xx`, `runner-loss`, and `install-failure`.
 *
 * `ts2306-not-a-module` was a member while `tsc -b`/`tsgo -b` subgraph builds
 * could tear a sibling package's emitted d.ts (six occurrences, 2026-08-14/16).
 * The single-project emit law removed every cross-package writer, so a TS2306
 * is a real signal again and the class was retired — do not re-admit it
 * without new torn-write evidence.
 *
 * Anything outside this domain is a code failure by default. Widening it is a
 * decision, not a convenience: every member is a licence to spend a rerun.
 *
 * **Gotchas**
 *
 * `setup-5xx` and `runner-loss` are the *safest* members despite being newer
 * than the log fingerprints, because both describe a job in which zero
 * repository commands executed — there is no branch state a rerun could paper
 * over. That is a stronger argument than the TS2589 fingerprint has, which
 * reruns a compiler that did run.
 *
 * `install-failure` is the weakest member and is admitted on population
 * grounds rather than proof: a broken lockfile matches it and no rerun will fix
 * that. The bound is what makes it safe to admit — one rerun per job per head
 * SHA, after which the second occurrence reports `rerun-spent` and the operator
 * sees a real signal instead of a loop.
 *
 * **Example** (List the fingerprinted flake classes)
 *
 * ```ts import.meta.vitest name="List the fingerprinted flake classes"
 * import { YeetMonitorFlakeClass } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetMonitorFlakeClass.literals)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetMonitorFlakeClass = LiteralKit([
  "ts2589-no-location",
  "ci-timeout",
  "setup-5xx",
  "runner-loss",
  "install-failure",
]).pipe(
  $I.annoteSchema("YeetMonitorFlakeClass", {
    title: "Yeet Monitor Flake Class",
    description: "One environment-only failure signature the merge loop may rerun once per job per head SHA.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type YeetMonitorFlakeClass = typeof YeetMonitorFlakeClass.Type;

const GITHUB_LOG_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z ?/u;
const GITHUB_LOG_COMMAND_MARKER_PATTERN = /^##\[[a-z]+\] ?/u;
const GITHUB_LOG_JOB_STEP_PREFIX_PATTERN = /^[^\t]*\t[^\t]*\t/u;

const CI_TIMEOUT_PATTERNS: ReadonlyArray<RegExp> = [
  /has exceeded the maximum execution time/u,
  /The action '[^']*' has timed out/u,
  /Test timed out in \d+\s*ms/u,
  /Hook timed out in \d+\s*ms/u,
  /timed out after \d+\s*(?:ms|s|m|seconds?|minutes?)/u,
];

const stripGithubLogPrefix: (line: string) => string = flow(
  Str.replace(GITHUB_LOG_JOB_STEP_PREFIX_PATTERN, ""),
  Str.replace(GITHUB_LOG_TIMESTAMP_PATTERN, ""),
  Str.replace(GITHUB_LOG_COMMAND_MARKER_PATTERN, "")
);

/**
 * Strip GitHub Actions log decoration so a job log reads like local output.
 *
 * **Details**
 *
 * `gh run view --log` prefixes every line with `<job>\t<step>\t`, a UTC
 * timestamp, and sometimes a `##[error]` workflow-command marker. Left in
 * place they defeat the Turbo `<package>:<task>: ` prefix match the TS2589
 * detector relies on, which downgrades a quarantinable flake into an
 * unrecognised diagnostic.
 *
 * **Example** (Normalize one decorated line)
 *
 * ```ts import.meta.vitest name="Normalize one decorated line"
 * import { stripYeetMonitorLogDecoration } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(stripYeetMonitorLogDecoration("2026-08-04T12:00:00.1234567Z ##[error]boom"))
 * ```
 *
 * @param log - Raw job log text as returned by `gh run view --log-failed`.
 * @returns The same log with per-line GitHub decoration removed.
 * @category formatting
 * @since 0.0.0
 */
export const stripYeetMonitorLogDecoration = (log: string): string =>
  pipe(Str.split(/\r?\n/u)(log), A.map(stripGithubLogPrefix), A.join("\n"));

const CI_CODE_FAILURE_PATTERN = /\berror TS\d+\b/u;
const CI_RUNTIME_FAILURE_PATTERN = /\b(?:AssertionError|TypeError|ReferenceError|SyntaxError)\b/u;

/**
 * Classify a failed-step region whose GitHub decoration is already removed.
 *
 * **Details**
 *
 * Normalization happens once. Stripping an already normalized diagnostic that
 * contains two tabs could erase the diagnostic and admit a mixed code failure.
 * A class must also hold without what the tests of a finished Vitest run
 * printed: a passing test's TS2589 or timeout fixture is no flake.
 *
 * **Example** (Refuse a mixed normalized diagnostic)
 *
 * ```ts import.meta.vitest name="Refuse a mixed normalized diagnostic"
 * import { classifyNormalizedLog } from "@beep/repo-cli/test/SharedInternals"
 * console.log(classifyNormalizedLog("error TS2322: bad\tx\ty\nTest timed out in 5000ms"))
 * ```
 *
 * @param normalized - Failed-step log text without per-line GitHub decoration.
 * @returns The flake class the whole region supports, or none.
 * @category predicates
 * @since 0.0.0
 */
export const classifyNormalizedLog = (normalized: string): O.Option<YeetMonitorFlakeClass> =>
  O.filter(flakeClassIn(normalized), (flake) =>
    O.exists(flakeClassIn(withoutTestOutput(normalized)), (remaining) => remaining === flake)
  );

const withoutTestOutput = (normalized: string): string =>
  A.join(
    replaceTestRuns(Str.split(stripGithubLogEscapes(normalized), /\r?\n/u), ({ finished, printed, failures }) =>
      finished ? failures : printed
    ),
    "\n"
  );

const flakeClassIn = (normalized: string): O.Option<YeetMonitorFlakeClass> => {
  if (CI_RUNTIME_FAILURE_PATTERN.test(normalized)) {
    return O.none();
  }
  if (O.isSome(detectNoLocationTs2589Flake(normalized))) {
    return O.some(YeetMonitorFlakeClass.Enum["ts2589-no-location"]);
  }
  if (CI_CODE_FAILURE_PATTERN.test(normalized)) {
    return O.none();
  }
  return A.some(CI_TIMEOUT_PATTERNS, (pattern) => pattern.test(normalized))
    ? O.some(YeetMonitorFlakeClass.Enum["ci-timeout"])
    : O.none();
};

/**
 * Classify a failed job's log against the merge loop's flake fingerprints.
 *
 * **Details**
 *
 * The TS2589 arm delegates to the quality lane's
 * `detectNoLocationTs2589Flake`, so the strictness rules stay defined in one
 * place: every TS2589 line must be attributed to a Turbo task, no other TS
 * diagnostic may appear, and Turbo's `Failed:` footer must agree.
 *
 * **Gotchas**
 *
 * Returning `None` is the safe answer and the caller must treat it as "needs
 * code fix". A truncated log capture must never reach here — the TS2589 rules
 * include "no other diagnostic *anywhere* in the output", which a truncated
 * capture cannot establish.
 *
 * **Example** (Recognize a timed-out suite)
 *
 * ```ts import.meta.vitest name="Recognize a timed-out suite"
 * import { detectYeetMonitorFlakeClass } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(detectYeetMonitorFlakeClass("Test timed out in 5000ms"))
 * ```
 *
 * @param log - Failing-step log for one job.
 * @returns The matched flake class, or `None` when the failure is not one.
 * @category predicates
 * @since 0.0.0
 */
export const detectYeetMonitorFlakeClass = (log: string): O.Option<YeetMonitorFlakeClass> =>
  classifyNormalizedLog(stripYeetMonitorLogDecoration(log));

// CSI colour sequences and OSC hyperlinks (`ESC]8;;<url> BEL`), both of which
// hosted job logs carry.
const GITHUB_LOG_ANSI_ESCAPE_PATTERN = /\u001B\[[0-9;?]*[0-9A-Za-z]|\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/gu;
const GITHUB_LOG_BYTE_ORDER_MARK_PATTERN = /^\uFEFF/u;
// Every step boundary the raw job log writes: `Run <script|owner/action@ref>`
// headers for run and `uses:` steps alike, the `start-action` markers around
// composite sub-steps, and the line that opens each post step.
const GITHUB_JOB_LOG_STEP_START_MARKERS: ReadonlyArray<string> = [
  "##[group]Run ",
  "##[start-action ",
  "Post job cleanup.",
];
const GITHUB_JOB_LOG_ERROR_MARKER = "##[error]";
const GITHUB_JOB_LOG_STEP_FAILURE_MARKER = "##[error]Process completed with exit code";
const GITHUB_JOB_LOG_LAST_ACT = "Cleaning up orphan processes";
const GITHUB_JOB_LOG_ORPHAN_MARKER = "Terminate orphan process";
const GITHUB_SET_UP_STEP = "Set up job";

/**
 * Remove the colour sequences and hyperlinks a hosted job log carries.
 *
 * **Example** (Read a coloured line)
 *
 * ```ts import.meta.vitest name="Read a coloured line"
 * import { stripGithubLogEscapes } from "@beep/repo-cli/test/SharedInternals"
 *
 * stripGithubLogEscapes("\u001B[31merror\u001B[0m: boom") // => "error: boom"
 * ```
 *
 * @param text - Job log text, one line or many.
 * @returns The text without terminal escapes.
 * @category formatting
 * @since 0.0.0
 */
export const stripGithubLogEscapes: (text: string) => string = Str.replace(GITHUB_LOG_ANSI_ESCAPE_PATTERN, "");

const normalizeJobEndpointLine: (line: string) => string = flow(
  stripGithubLogEscapes,
  Str.replace(GITHUB_LOG_BYTE_ORDER_MARK_PATTERN, ""),
  Str.replace(GITHUB_LOG_TIMESTAMP_PATTERN, "")
);

const isJobLogStepStart = (line: string): boolean =>
  A.some(GITHUB_JOB_LOG_STEP_START_MARKERS, (marker) => Str.startsWith(marker)(line));

/**
 * Cut the failing step out of a whole-job log served by the per-job endpoint.
 *
 * **Details**
 *
 * `gh api repos/{owner}/{repo}/actions/jobs/<id>/logs` serves a completed
 * job's log while its parent run is still in progress, which
 * `gh run view --log-failed` refuses to do. That endpoint's format differs:
 * no `<job>\t<step>\t` prefix, terminal colour escapes left in, and every step
 * of the job rather than only the failing ones. A step starts at a
 * `##[group]Run ` header (run and `uses:` steps alike), a `##[start-action `
 * marker, or `Post job cleanup.`; the failing step is the one holding the last
 * `##[error]Process completed with exit code` line, or the last `##[error]`
 * when no step reported an exit code (an action step failing on its own
 * message). Keying on the last marker matters: `::error::` annotations and
 * `continue-on-error` steps emit earlier `##[error]` lines in steps that did
 * not fail the job.
 *
 * **Gotchas**
 *
 * `None` means "cannot classify": no `##[error]` at all (the log has not
 * materialized, or the body is not a job log) or no step boundary before the
 * failure. The caller must treat it as an unreadable log, never as a verdict —
 * an unbounded region could carry an earlier step's retry timeouts into the
 * `ci-timeout` fingerprint.
 *
 * **Example** (Isolate the failing step)
 *
 * ```ts import.meta.vitest name="Isolate the failing step"
 * import { isolateYeetMonitorJobLogFailure } from "@beep/repo-cli/test/Yeet"
 *
 * const log = [
 *   "2026-10-01T12:00:00.1Z ##[group]Run bun install",
 *   "2026-10-01T12:00:01.1Z done",
 *   "2026-10-01T12:00:02.1Z ##[group]Run bun run check",
 *   "2026-10-01T12:00:03.1Z \u001B[31mboom\u001B[0m",
 *   "2026-10-01T12:00:04.1Z ##[error]Process completed with exit code 1.",
 * ].join("\n")
 * console.log(isolateYeetMonitorJobLogFailure(log)) // Some("Run bun run check\nboom\nProcess completed with exit code 1.")
 * ```
 *
 * @param log - Raw job log text as returned by the per-job logs endpoint.
 * @returns The failing step's lines without timestamps, escapes, or command markers, or `None` when no failing step can be bounded.
 * @category formatting
 * @since 0.0.0
 */
export const isolateYeetMonitorJobLogFailure = (log: string): O.Option<string> => {
  const lines = A.map(Str.split(/\r?\n/u)(log), normalizeJobEndpointLine);
  return pipe(
    A.findLastIndex(lines, Str.startsWith(GITHUB_JOB_LOG_STEP_FAILURE_MARKER)),
    O.orElse(() => A.findLastIndex(lines, Str.startsWith(GITHUB_JOB_LOG_ERROR_MARKER))),
    O.flatMap((errorIndex) =>
      O.map(A.findLastIndex(A.take(lines, errorIndex + 1), isJobLogStepStart), (start) => {
        const end = O.match(A.findFirstIndex(A.drop(lines, errorIndex + 1), isJobLogStepStart), {
          onNone: () => lines.length,
          onSome: (offset) => errorIndex + 1 + offset,
        });
        return pipe(
          lines,
          A.take(end),
          A.drop(start),
          A.map(Str.replace(GITHUB_LOG_COMMAND_MARKER_PATTERN, "")),
          A.join("\n")
        );
      })
    )
  );
};

/**
 * Workflow names whose pull-request runs participate in automatic flake recovery.
 *
 * **Example** (Inspect the allowlist)
 *
 * ```ts import.meta.vitest name="Inspect the allowlist"
 * import { MonitorRerunWorkflow } from "@beep/repo-cli/test/SharedInternals"
 * MonitorRerunWorkflow.literals.length // => 6
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MonitorRerunWorkflow = LiteralKit([
  "Check",
  "Heavy Admit",
  "Vercel Deploy",
  "Job Context Contract PR",
  "Hub pipe security",
  "Skills Update Train",
]).pipe(
  $I.annoteSchema("MonitorRerunWorkflow", {
    description:
      "Explicit pull-request workflow allowlist for environment-only recovery; production and manual events remain excluded.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type MonitorRerunWorkflow = typeof MonitorRerunWorkflow.Type;

/**
 * **Example** (Refuse an uncertain cancelled step)
 *
 * ```ts import.meta.vitest name="Refuse an uncertain cancelled step"
 * import { KnownFailedJobStepConclusion } from "@beep/repo-cli/test/SharedInternals"
 * import * as S from "effect/Schema"
 * S.is(KnownFailedJobStepConclusion)("cancelled") // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const KnownFailedJobStepConclusion = LiteralKit(["success", "skipped", "failure", "timed_out"]).pipe(
  $I.annoteSchema("KnownFailedJobStepConclusion", {
    description: "Terminal step outcomes whose evidence can be classified without losing an uncertain cancellation.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type KnownFailedJobStepConclusion = typeof KnownFailedJobStepConclusion.Type;

/**
 * Check workflow and event scope before granting automatic recovery ownership.
 *
 * **Example** (Refuse a production deployment)
 *
 * ```ts import.meta.vitest name="Refuse a production deployment"
 * import { monitorRerunWorkflowSupported } from "@beep/repo-cli/test/SharedInternals"
 * monitorRerunWorkflowSupported("Vercel Deploy", "push") // => false
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const monitorRerunWorkflowSupported: {
  (event: string): (name: string) => boolean;
  (name: string, event: string): boolean;
} = dual(2, (name: string, event: string): boolean =>
  event === "pull_request"
    ? S.is(MonitorRerunWorkflow)(name)
    : event === "push" && A.contains(["Check", "Hub pipe security"], name)
);

/**
 * **Example** (Describe API step evidence)
 *
 * ```ts import.meta.vitest name="Describe API step evidence"
 * import { FailedJobLogStep } from "@beep/repo-cli/test/SharedInternals"
 * const step = FailedJobLogStep.make({ name: "Run check", conclusion: "failure", started_at: null, completed_at: null })
 * step.name // => "Run check"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FailedJobLogStep extends S.Opaque<FailedJobLogStep, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    conclusion: S.NullOr(S.String),
    started_at: S.NullOr(S.String),
    completed_at: S.NullOr(S.String),
  }).pipe(
    $I.annoteSchema("FailedJobLogStep", {
      description:
        "Step name, conclusion and timestamps from the Actions job API, used to establish failed-log coverage.",
    })
  )
) {}

class FailedJobLogRegion extends S.Opaque<FailedJobLogRegion, { readonly brand: unique symbol }>()(
  S.Struct({
    title: S.String,
    lines: S.Array(S.String),
    times: S.Array(S.DateTimeUtc),
    timedLineCount: S.Natural,
  }).pipe(
    $I.annoteSchema("FailedJobLogRegion", {
      description: "One relevant endpoint log region before workflow-command decoration is removed.",
    })
  )
) {}

const decodeLogTime = S.decodeUnknownOption(S.DateTimeUtcFromString);
const logTime = (line: string) =>
  pipe(O.fromNullishOr(GITHUB_LOG_TIMESTAMP_PATTERN.exec(line)?.[0]), O.flatMap(flow(Str.trim, decodeLogTime)));
const stripEndpointEscapes = flow(
  Str.replace(GITHUB_LOG_ANSI_ESCAPE_PATTERN, ""),
  Str.replace(GITHUB_LOG_BYTE_ORDER_MARK_PATTERN, "")
);
const stepRange = (step: FailedJobLogStep) =>
  pipe(
    O.all([decodeLogTime(step.started_at), decodeLogTime(step.completed_at)]),
    O.filter(([start, end]) => DateTime.toEpochMillis(start) <= DateTime.toEpochMillis(end))
  );
const regionWithinStep = (region: FailedJobLogRegion, step: FailedJobLogStep): boolean =>
  A.isReadonlyArrayNonEmpty(region.times) &&
  region.timedLineCount === region.times.length &&
  O.exists(stepRange(step), ([start, end]) =>
    A.every(region.times, (time) => {
      const value = DateTime.toEpochMillis(time);
      return value >= DateTime.toEpochMillis(start) && value < DateTime.toEpochMillis(end) + 1000;
    })
  );
const stepConclusionIsKnown = (step: FailedJobLogStep): boolean =>
  O.exists(githubConclusion(step.conclusion), S.is(KnownFailedJobStepConclusion));
const stepFailed = (step: FailedJobLogStep): boolean =>
  O.exists(githubConclusion(step.conclusion), (value) => value === "failure" || value === "timed_out");
const stepPassed = (step: FailedJobLogStep): boolean =>
  O.exists(githubConclusion(step.conclusion), (value) => value === "success");

class MappedFailedJobLogRegion extends S.Opaque<MappedFailedJobLogRegion, { readonly brand: unique symbol }>()(
  S.Struct({ index: S.Natural, region: FailedJobLogRegion }).pipe(
    $I.annoteSchema("MappedFailedJobLogRegion", {
      description: "A relevant log region attributed to one API step ordinal.",
    })
  )
) {}

const logLineHasFailure = (line: string): boolean =>
  Str.startsWith(GITHUB_JOB_LOG_ERROR_MARKER)(line) ||
  CI_CODE_FAILURE_PATTERN.test(line) ||
  CI_RUNTIME_FAILURE_PATTERN.test(line);

const failedLogRegions = (
  raw: ReadonlyArray<string>,
  lines: ReadonlyArray<string>,
  starts: ReadonlyArray<number>
): ReadonlyArray<FailedJobLogRegion> =>
  pipe(
    starts,
    A.map((start, index) => {
      const end = O.getOrElse(A.get(starts, index + 1), () => lines.length);
      const regionLines = pipe(lines, A.take(end), A.drop(start));
      if (!A.some(regionLines, logLineHasFailure)) return O.none();
      const regionRaw = pipe(raw, A.take(end), A.drop(start));
      return FailedJobLogRegion.makeOption({
        title: pipe(A.join(A.take(regionLines, 1), ""), Str.replace(GITHUB_LOG_COMMAND_MARKER_PATTERN, "")),
        lines: regionLines,
        times: A.getSomes(A.map(regionRaw, logTime)),
        timedLineCount: A.length(A.filter(regionRaw, (line) => Str.isNonEmpty(Str.trim(line)))),
      });
    }),
    A.getSomes
  );

const regionHasCompleteTimeEvidence = (region: FailedJobLogRegion, steps: ReadonlyArray<FailedJobLogStep>): boolean =>
  region.times.length === region.timedLineCount &&
  A.isReadonlyArrayNonEmpty(region.times) &&
  A.some(steps, (step) => O.isSome(stepRange(step)));

const regionStepCandidates = (
  region: FailedJobLogRegion,
  steps: ReadonlyArray<FailedJobLogStep>
): ReadonlyArray<number> => {
  const named = pipe(
    steps,
    A.map((step, index) => (step.name === region.title ? O.some(index) : O.none())),
    A.getSomes
  );
  const timed = pipe(
    steps,
    A.map((step, index) => (regionWithinStep(region, step) ? O.some(index) : O.none())),
    A.getSomes
  );
  const completeTimeEvidence = regionHasCompleteTimeEvidence(region, steps);
  return A.isReadonlyArrayNonEmpty(named) ? (completeTimeEvidence ? A.intersection(named, timed) : named) : timed;
};

const regionContradictsStepTime = (region: FailedJobLogRegion, step: FailedJobLogStep): boolean => {
  const start = decodeLogTime(step.started_at);
  const end = decodeLogTime(step.completed_at);
  const reversed = O.exists(
    O.all([start, end]),
    ([first, last]) => DateTime.toEpochMillis(first) > DateTime.toEpochMillis(last)
  );
  return (
    reversed ||
    A.some(region.times, (time) => {
      const value = DateTime.toEpochMillis(time);
      return (
        O.exists(start, (first) => value < DateTime.toEpochMillis(first)) ||
        O.exists(end, (last) => value >= DateTime.toEpochMillis(last) + 1000)
      );
    })
  );
};

const regionStepIndex = (
  region: FailedJobLogRegion,
  steps: ReadonlyArray<FailedJobLogStep>,
  fallback: O.Option<number>
): O.Option<number> => {
  const candidates = regionStepCandidates(region, steps);
  const selected =
    candidates.length === 1
      ? A.head(candidates)
      : !regionHasCompleteTimeEvidence(region, steps) && candidates.length === 0
        ? fallback
        : O.none();
  return O.filter(selected, (index) =>
    O.exists(A.get(steps, index), (step) => !regionContradictsStepTime(region, step))
  );
};

const mapFailedLogRegions = (
  regions: ReadonlyArray<FailedJobLogRegion>,
  steps: ReadonlyArray<FailedJobLogStep>,
  fallback: O.Option<number>
): O.Option<ReadonlyArray<MappedFailedJobLogRegion>> => {
  let mapped: ReadonlyArray<MappedFailedJobLogRegion> = [];
  for (const region of regions) {
    const selected = regionStepIndex(region, steps, fallback);
    if (O.isNone(selected)) return O.none();
    if (O.exists(A.last(mapped), (entry) => entry.index > selected.value)) return O.none();
    mapped = A.append(mapped, MappedFailedJobLogRegion.make({ index: selected.value, region }));
  }
  return O.some(mapped);
};

const failedStepLogEvidence = (
  step: FailedJobLogStep,
  index: number,
  mapped: ReadonlyArray<MappedFailedJobLogRegion>
): O.Option<ReadonlyArray<string>> => {
  const own = A.filter(mapped, (entry) => entry.index === index);
  if (!stepFailed(step)) return A.isReadonlyArrayNonEmpty(own) && !stepPassed(step) ? O.none() : O.some([]);
  if (A.isReadonlyArrayEmpty(own)) return O.none();
  return O.some([
    pipe(
      own,
      A.flatMap((entry) => entry.region.lines),
      A.map(Str.replace(GITHUB_LOG_COMMAND_MARKER_PATTERN, "")),
      A.join("\n")
    ),
  ]);
};

/**
 * Bound every actually failed step, preserving API step and endpoint log order.
 *
 * **Details**
 *
 * Only names or unique timestamp intervals may discard continue-on-error noise
 * from a successful step. A single-region/single-failure endpoint has an
 * unambiguous structural fallback. Missing, ambiguous, reversed or incomplete
 * mappings return None. That is no verdict: the caller needs
 * {@link jobLogRulesOutFlake} or a person, and must never read it as a flake.
 *
 * **Example** (Refuse an unbounded response)
 *
 * ```ts import.meta.vitest name="Refuse an unbounded response"
 * import { isolateFailedJobLogSteps } from "@beep/repo-cli/test/SharedInternals"
 * console.log(isolateFailedJobLogSteps("timeout", []))
 * ```
 *
 * @category formatting
 * @since 0.0.0
 */
export const isolateFailedJobLogSteps: {
  (steps: ReadonlyArray<FailedJobLogStep>): (log: string) => O.Option<ReadonlyArray<string>>;
  (log: string, steps: ReadonlyArray<FailedJobLogStep>): O.Option<ReadonlyArray<string>>;
} = dual(2, (log: string, steps: ReadonlyArray<FailedJobLogStep>): O.Option<ReadonlyArray<string>> => {
  if (!A.every(steps, stepConclusionIsKnown)) return O.none();
  const raw = A.map(Str.split(log, /\r?\n/u), stripEndpointEscapes);
  const lines = A.map(raw, Str.replace(GITHUB_LOG_TIMESTAMP_PATTERN, ""));
  const starts = pipe(
    lines,
    A.map((line, index) => (isJobLogStepStart(line) ? O.some(index) : O.none())),
    A.getSomes
  );
  const failedIndices = pipe(
    steps,
    A.map((step, index) => (stepFailed(step) ? O.some(index) : O.none())),
    A.getSomes
  );
  if (!A.isReadonlyArrayNonEmpty(starts) || A.isReadonlyArrayEmpty(failedIndices)) return O.none();
  if (A.some(A.take(lines, A.headNonEmpty(starts)), logLineHasFailure)) return O.none();
  const regions = failedLogRegions(raw, lines, starts);
  if (A.isReadonlyArrayEmpty(regions)) return O.none();
  const fallback =
    starts.length === 1 && regions.length === 1 && failedIndices.length === 1 ? A.head(failedIndices) : O.none();
  return pipe(
    mapFailedLogRegions(regions, steps, fallback),
    O.flatMap((mapped) => O.all(A.map(steps, (step, index) => failedStepLogEvidence(step, index, mapped)))),
    O.map(A.flatten)
  );
});

const jobLogIsComplete = (lines: ReadonlyArray<string>): boolean =>
  O.exists(
    A.findLast(lines, (line) => Str.isNonEmpty(Str.trim(line)) && !Str.startsWith(GITHUB_JOB_LOG_ORPHAN_MARKER)(line)),
    (line) => line === GITHUB_JOB_LOG_LAST_ACT
  );

const holdsFlakeText = (normalized: string): boolean =>
  Str.includes("TS2589")(normalized) || A.some(CI_TIMEOUT_PATTERNS, (pattern) => pattern.test(normalized));

/**
 * Tell from a whole job log that no failed step can carry a flake class.
 *
 * **Details**
 *
 * For a log whose failed steps {@link isolateFailedJobLogSteps} cannot bound.
 * When no section holds a timeout or a TS2589 outside what the tests of a
 * finished run printed, giving any section to the failed step gives the same
 * answer: no flake. The failures Vitest itself reports still count.
 *
 * **Gotchas**
 *
 * `false` is no verdict. It covers a log cut short, a step with an uncertain
 * conclusion, a job that failed while it was set up, whatever failed after it,
 * and such flake text in any step, failed or not.
 *
 * **Example** (Rule out a flake without step times)
 *
 * ```ts import.meta.vitest name="Rule out a flake without step times"
 * import { FailedJobLogStep, jobLogRulesOutFlake } from "@beep/repo-cli/test/SharedInternals"
 *
 * const step = FailedJobLogStep.make({ name: "Lint", conclusion: "failure", started_at: null, completed_at: null })
 * jobLogRulesOutFlake("##[group]Run lint\nunused import\nCleaning up orphan processes", [step]) // => true
 * ```
 *
 * @param log - Raw job log text as returned by the per-job logs endpoint.
 * @param steps - The job's steps as the Actions API reports them.
 * @returns Whether the log is complete and free of flake text.
 * @category predicates
 * @since 0.0.0
 */
export const jobLogRulesOutFlake: {
  (steps: ReadonlyArray<FailedJobLogStep>): (log: string) => boolean;
  (log: string, steps: ReadonlyArray<FailedJobLogStep>): boolean;
} = dual(2, (log: string, steps: ReadonlyArray<FailedJobLogStep>): boolean => {
  const lines = A.map(Str.split(log, /\r?\n/u), normalizeJobEndpointLine);
  const starts = A.getSomes(A.map(lines, (line, index) => (isJobLogStepStart(line) ? O.some(index) : O.none())));
  const sections = A.zipWith([0, ...starts], [...starts, lines.length], (start, end) =>
    pipe(lines, A.take(end), A.drop(start), A.map(Str.replace(GITHUB_LOG_COMMAND_MARKER_PATTERN, "")), A.join("\n"))
  );
  const failed = A.filter(steps, stepFailed);
  return (
    A.every(steps, stepConclusionIsKnown) &&
    A.isReadonlyArrayNonEmpty(failed) &&
    !A.some(failed, (step) => step.name === GITHUB_SET_UP_STEP) &&
    jobLogIsComplete(lines) &&
    !A.some(sections, flow(withoutTestOutput, holdsFlakeText))
  );
});
