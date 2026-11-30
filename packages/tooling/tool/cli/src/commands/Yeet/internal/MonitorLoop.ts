/**
 * The `yeet monitor --until-merged` merge loop.
 *
 * Plain `yeet monitor` watches one head SHA and exits on the first red, so every
 * fix wave costs the operator a manual re-arm. The merge loop instead follows
 * the pull request itself: it re-reads status each poll, picks up whatever head
 * SHA the branch now carries, and only stops when the PR reaches a terminal
 * state — `MERGED` (which hands off to the post-merge sweep), `CLOSED`, or an
 * operator interrupt.
 *
 * **Details**
 *
 * A red wave is triaged, not surrendered to. Each failed job is matched against
 * the flake fingerprints this repo has evidence for and a match buys exactly one
 * rerun per job per head SHA. Anything else is reported as "needs code fix" and
 * the loop keeps following, so the operator sees the classification instead of a
 * dead session. Classification is job-level, not run-level: a completed red job
 * is triaged on the poll after it concludes, while sibling jobs are still
 * running — the loop never waits for the workflow run's own conclusion to say
 * what already failed.
 *
 * Fingerprints come in two families, and the cheap family is consulted first.
 * *Shape* fingerprints (`setup-5xx`, `runner-loss`) read only the job record the
 * loop already fetched, so they cost no extra request; *log* fingerprints
 * (`ts2589-no-location`, `ci-timeout`) need the failing-step log. Ordering them
 * shape-first is not only a saving: a job the control plane killed before any
 * step concluded frequently has no fetchable log at all, so a log-first loop
 * classifies exactly the failures it can most safely rerun as "needs code fix".
 *
 * **Gotchas**
 *
 * Reruns go through `gh run rerun --job <databaseId>`, never
 * `gh run rerun --failed`. `--failed` reruns *every* failed job in the workflow
 * run, which re-executes genuine reds coexisting with the flake and silently
 * spends a budget that is defined per job — the bound would stop being a bound.
 *
 * The budget is in-memory and keyed by `(headSha, jobName)`, so a new push
 * earns a fresh rerun allowance by construction and a resumed session starts
 * from zero. That is deliberate: the budget exists to stop this loop from
 * spinning, not to be a durable ledger.
 *
 * The key uses the job *name*, never the `databaseId`, because a job record is
 * per-attempt: rerunning creates a new workflow-run attempt whose jobs carry
 * fresh ids. Keying on the id would make every rerun's own output miss the
 * budget it just spent, and the bound would be unbounded. The executed command
 * still addresses the id — execution is attempt-scoped, only the idempotency
 * key is not.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig";
import { repoRunOutputBound } from "@beep/repo-cli-kit/process/StepExec";
import { UUID } from "@beep/repo-cli-kit/schema/Uuid";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import { dual, flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubRateLimitSampler } from "../../../internal/github/GithubRateLimitSampler.ts";
import {
  detectGithubJobShapeClass,
  GithubJobRecord,
  GithubJobShapeClass,
  GithubJobStepRecord,
  githubConclusion,
  githubJobShapeEvidence,
} from "../../../internal/github/index.ts";
import { runRepoCommandCaptureSplit } from "../../../internal/repo-run/index.ts";
import { decideHeavyAdmission, HeavyAdmission, HeavyAdmissionEvent } from "../../Ci/HeavyAdmission.ts";
import { detectNoLocationTs2589Flake } from "../../Quality/internal/FlakeQuarantine.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import {
  readYeetAckState,
  writeYeetAckReceipt,
  YeetAckClearedResolution,
  YeetAckFixResolution,
  YeetAckReceipt,
} from "./Ack.ts";
import { runYeetAutomaticCloseout } from "./Closeout.ts";
import { convergeYeetInbox, pollYeetPrCommentRows, YeetConvergeObservation, YeetPrCommentWindow } from "./Converge.ts";
import { makeYeetGhLoginOnce } from "./GhOps.ts";
import {
  appendYeetInboxRowOnce,
  YeetBaseConflictCapsule,
  YeetPrMergeReadyCapsule,
  YeetPrMergeReadyRow,
  yeetBaseConflictRowId,
  yeetInboxHoldsRow,
  yeetPrMergeReadyRowId,
} from "./Inbox.ts";
import {
  loadYeetInboxRowIds,
  loadYeetPrWave,
  loadYeetPushToAckTimeline,
  renderYeetPrWaveLine,
  YeetPrWaveReturn,
} from "./InboxView.ts";
import {
  readYeetMonitorActingLogin,
  replayYeetMonitorComments,
  YeetMonitorCommentConsumer,
} from "./MonitorComments.ts";
import {
  renderYeetHeadTimeline,
  renderYeetPushToAckTimeline,
  YEET_MONITOR_POLL_ERROR_BUDGET,
  YeetHeadTimeline,
  YeetMonitorAttachment,
  YeetMonitorTerminalState,
  YeetUntilMergedPolicy,
  yeetHeadTimelineStamp,
  yeetHeadTimelineStampRed,
  yeetMonitorLoopTerminals,
  yeetMonitorPolicyConverges,
  yeetMonitorPolicyTerminals,
  yeetPushToReadyMillis,
} from "./MonitorPolicy.ts";
import {
  decideYeetGithubRateLimitPause,
  readYeetGithubRateLimit,
  renderYeetGithubRateLimitPause,
  resolveYeetGithubRateLimitKind,
  stepYeetMonitorPollBudget,
  YeetGithubRateLimitPauseInput,
  YeetMonitorPollBudget,
  YeetMonitorPollOutcome,
} from "./MonitorRateLimit.ts";
import { PROOF_JOB_ENV } from "./ProofJob.ts";
import { updateProofJobBookkeeping } from "./ProofJobLauncher.ts";
import {
  dispatchYeetBaseConflict,
  stampYeetWaveRedSet,
  supersedeYeetDispatchState,
  yeetBaseConflictGeneration,
  yeetBaseConflictWalk,
  yeetRedSetKey,
  yeetWaveRedSetKey,
} from "./Remediation.ts";
import { ReviewLaneHeadRow, ReviewLaneMergeReadyRow, YEET_REVIEW_LANE_SCHEMA_VERSION } from "./ReviewLane.schemas.ts";
import { recordYeetReviewLaneRows } from "./ReviewLane.ts";
import { renderYeetReviewWindowHold } from "./ReviewWindow.ts";
import { YeetSettleVerdict, yeetSettleCensusRequires } from "./Settle.schemas.ts";
import {
  deriveSettleVerdict,
  readYeetChangedPaths,
  readYeetRulesetRequiredContexts,
  rememberRegistered,
  renderYeetSettleDetail,
  YeetGatedContextFamily,
  YeetRulesetRequiredContexts,
  YeetSettleCheck,
  YeetSettleInput,
  yeetBaseConflictFor,
  yeetBaseMergeableFor,
  yeetConflictBaseFor,
  yeetGatedFamiliesFor,
  yeetSettleClockReset,
} from "./Settle.ts";
import {
  readSquashCommitlint,
  renderSquashCommitlintVerdict,
  SquashCommitlintUnavailable,
  SquashCommitlintVerdict,
  SquashPullRequestFacts,
} from "./SquashCommitlint.ts";
import {
  collectRemoteWorkflowRuns,
  collectYeetStatus,
  deriveYeetReadyPendingFlip,
  renderYeetStatusSummary,
  writeYeetStatusSnapshot,
  YeetStatusSnapshot,
} from "./Status.ts";
import { executeSweep } from "./Sweep.ts";
import {
  mergeReadyCriterionHolds,
  YeetMergeReady,
  YeetMergeReadyCriteria,
  YeetMergeReadyCriterion,
} from "./Verdict.ts";
import { YeetWatchThread, yeetFirstRed } from "./WatchStream.ts";
import { escalateYeetPrWave } from "./WaveNotifier.ts";
import type { Git } from "@beep/git/Git";
import type { GitHubError } from "@beep/github/GitHubError";
import type * as Context from "effect/Context";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Scope from "effect/Scope";
import type { GithubRateLimitSamplerShape } from "../../../internal/github/GithubRateLimitSampler.ts";
import type { RepoRunContext } from "../../../internal/repo-run/index.ts";
import type { YeetGithubServices } from "./GhOps.ts";
import type { YeetPrCommentRow } from "./Inbox.ts";
import type { YeetMonitorLoopPolicy } from "./MonitorPolicy.ts";
import type { YeetGithubRateLimitKind, YeetGithubRateLimitSnapshot } from "./MonitorRateLimit.ts";
import type { YeetBaseConflictWalk } from "./Remediation.ts";
import type { YeetReviewWindow } from "./ReviewWindow.ts";
import type { YeetStatusReviewThread } from "./Status.schemas.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/MonitorLoop");

// Merge readiness waits out a 20-minute review window, so 90 s of latency is
// immaterial, while every monitor on the fleet polls one shared GitHub bucket.
const mergeLoopPollInterval = Duration.seconds(90);

/**
 * **Details**
 *
 * Every member is an evidence-backed class, not a guess. `ts2589-no-location`
 * is the Effect-patched native compiler counting instantiations across parallel
 * checker threads and tipping a near-ceiling package over the limit — it emits
 * `error TS2589` with no file location and never reproduces standalone.
 * `ci-timeout` is a heavy or property-based suite exceeding a runner limit that
 * it clears locally in seconds. The remaining three are shape classes shared
 * with the lane-timings collector and defined in `internal/github/JobShape`:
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
 * ```ts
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
 * ```ts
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

const classifyNormalizedLog = (normalized: string): O.Option<YeetMonitorFlakeClass> => {
  if (O.isSome(detectNoLocationTs2589Flake(normalized))) {
    return O.some(YeetMonitorFlakeClass.Enum["ts2589-no-location"]);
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
 * ```ts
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

const normalizeJobEndpointLine: (line: string) => string = flow(
  Str.replace(GITHUB_LOG_ANSI_ESCAPE_PATTERN, ""),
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
 * ```ts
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
 * A failed hosted job, already classified against the flake fingerprints.
 *
 * **Details**
 *
 * `logPending` records the one state that is neither a classification nor a
 * verdict: the job is red, no shape fingerprint matched, and its failing-step
 * log could not be fetched *while the parent run is still in progress* — log
 * materialization lags job completion by a few seconds. The planner turns it
 * into an `awaiting-log` decision instead of the conservative
 * "needs code fix", because the next poll can genuinely change the answer.
 * Once the parent run has concluded, an unreadable log stops being pending and
 * the conservative reading stands.
 * `runCompleted` separately prevents a known-flake rerun from being attempted
 * while GitHub still rejects job reruns for the active parent run.
 *
 * **Example** (Describe an unclassified red job)
 *
 * ```ts
 * import { YeetMonitorFailedJob } from "@beep/repo-cli/test/Yeet"
 *
 * const job = YeetMonitorFailedJob.make({ databaseId: 991, name: "Check" })
 * console.log(job.flakeClass)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorFailedJob extends S.Opaque<YeetMonitorFailedJob, { readonly brand: unique symbol }>()(
  S.Struct({
    databaseId: S.Finite,
    name: S.String,
    flakeClass: YeetMonitorFlakeClass.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    logPending: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    runCompleted: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(true)),
      S.withDecodingDefaultTypeKey(Effect.succeed(true))
    ),
  }).pipe(
    $I.annoteSchema("YeetMonitorFailedJob", {
      description: "One failed hosted job paired with the flake class its log matched, if any.",
    })
  )
) {}

/**
 * A job the loop will rerun once, having matched a flake fingerprint.
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorRerunJob extends S.Opaque<YeetMonitorRerunJob, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.tag("rerun"),
    databaseId: S.Finite,
    name: S.String,
    flakeClass: YeetMonitorFlakeClass,
    command: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("YeetMonitorRerunJob", {
      description: "A flake-matching job the merge loop reruns once for this head SHA.",
    })
  )
) {}

/**
 * A job that matched a fingerprint but already spent its rerun on this SHA.
 *
 * **Details**
 *
 * A second identical failure at the same SHA is evidence against the
 * environment-only reading: the loop reports it and stops paying for it.
 * "Identical" is judged by job name, so the rerun's own attempt — a fresh
 * `databaseId` for the same logical job — lands here rather than buying
 * another allowance.
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorRerunSpent extends S.Opaque<YeetMonitorRerunSpent, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.tag("rerun-spent"),
    databaseId: S.Finite,
    name: S.String,
    flakeClass: YeetMonitorFlakeClass,
  }).pipe(
    $I.annoteSchema("YeetMonitorRerunSpent", {
      description: "A flake-matching job whose one rerun for this head SHA is already spent.",
    })
  )
) {}

/**
 * A red job whose log matched no fingerprint: the branch needs a code fix.
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorNeedsCodeFix extends S.Opaque<YeetMonitorNeedsCodeFix, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.tag("needs-code-fix"),
    databaseId: S.Finite,
    name: S.String,
  }).pipe(
    $I.annoteSchema("YeetMonitorNeedsCodeFix", {
      description: "A red job the merge loop refuses to rerun because its failure matched no known flake class.",
    })
  )
) {}

/**
 * A red job whose failing-step log is not fetchable yet: reclassify next poll.
 *
 * **Details**
 *
 * Only reachable while the parent workflow run is still in progress — the loop
 * now classifies completed red jobs without waiting for the run's own
 * conclusion, and GitHub materializes a job's log a few seconds after the job
 * completes. The decision spends nothing and asserts nothing: the same job is
 * classified again on the next poll, when the log usually exists.
 *
 * **Example** (Defer a red job)
 *
 * ```ts
 * import { YeetMonitorAwaitingLog } from "@beep/repo-cli/test/Yeet"
 *
 * const decision = YeetMonitorAwaitingLog.make({ databaseId: 991, name: "Check" })
 * console.log(decision.status) // "awaiting-log"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorAwaitingLog extends S.Opaque<YeetMonitorAwaitingLog, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.tag("awaiting-log"),
    databaseId: S.Finite,
    name: S.String,
  }).pipe(
    $I.annoteSchema("YeetMonitorAwaitingLog", {
      description: "A red job inside an in-progress run whose failing-step log is not yet fetchable.",
    })
  )
) {}

/**
 * A flake-matching job whose parent run must finish before GitHub can rerun it.
 *
 * **Details**
 *
 * The decision spends no rerun allowance. The next poll classifies the same
 * job again, and only a completed parent run can turn it into `rerun`. This
 * avoids hammering `gh run rerun --job` on every poll while the run is active.
 *
 * **Example** (Defer a rerun)
 *
 * ```ts
 * import { YeetMonitorAwaitingRun } from "@beep/repo-cli/test/Yeet"
 *
 * const decision = YeetMonitorAwaitingRun.make({ databaseId: 991, name: "Check" })
 * console.log(decision.status) // "awaiting-run"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetMonitorAwaitingRun extends S.Opaque<YeetMonitorAwaitingRun, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.tag("awaiting-run"),
    databaseId: S.Finite,
    name: S.String,
  }).pipe(
    $I.annoteSchema("YeetMonitorAwaitingRun", {
      description: "A flake-matching red job deferred until its parent workflow run completes.",
    })
  )
) {}

/**
 * **Example** (Decode a needs-code-fix decision)
 *
 * ```ts
 * import { YeetMonitorJobDecision } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const decoded = S.decodeUnknownOption(YeetMonitorJobDecision)({
 *   status: "needs-code-fix",
 *   databaseId: 991,
 *   name: "Check",
 * })
 * console.log(decoded)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetMonitorJobDecision = S.Union([
  YeetMonitorRerunJob,
  YeetMonitorRerunSpent,
  YeetMonitorNeedsCodeFix,
  YeetMonitorAwaitingLog,
  YeetMonitorAwaitingRun,
]).pipe(
  S.toTaggedUnion("status"),
  $I.annoteSchema("YeetMonitorJobDecision", {
    description: "What the merge loop decided about one red hosted job.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type YeetMonitorJobDecision = typeof YeetMonitorJobDecision.Type;

/**
 * The set of `(head SHA, job name)` pairs whose single rerun is already spent.
 *
 * @category models
 * @since 0.0.0
 */
export type YeetMonitorRerunBudget = HashSet.HashSet<string>;

/**
 * A merge loop that has spent no reruns yet.
 *
 * **Example** (Start a fresh budget)
 *
 * ```ts
 * import { emptyYeetMonitorRerunBudget } from "@beep/repo-cli/test/Yeet"
 * import * as HashSet from "effect/HashSet";
 * console.log(HashSet.size(emptyYeetMonitorRerunBudget))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const emptyYeetMonitorRerunBudget: YeetMonitorRerunBudget = HashSet.empty<string>();

/**
 * Build the budget key that scopes one rerun to one job at one head SHA.
 *
 * **Details**
 *
 * The job identity in the key is `job.name`, not `job.databaseId`, because
 * GitHub job records are per-attempt. `gh run rerun --job <id>` creates a new
 * attempt of the workflow run, and the next `gh run view --json jobs` returns
 * the same logical job under a *new* `databaseId`. Keyed on the id, the very
 * failure a rerun produced would miss the budget entry that rerun spent, and
 * the loop could rerun the same job forever at one head SHA. The name is the
 * identifier stable across attempts, so it is what bounds the allowance.
 *
 * **Gotchas**
 *
 * Matrix jobs sharing a `name` collide into one allowance — deliberately
 * chosen: a collision under-spends (one rerun covers the shard family) whereas
 * an id-key over-spends without limit, and only one of those two failure
 * directions is a bound.
 *
 * **Example** (Key one job at one SHA)
 *
 * ```ts
 * import { yeetMonitorRerunKey } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetMonitorRerunKey("abc123", "Check"))
 * ```
 *
 * @param headSha - Head SHA the failing job ran against.
 * @param jobName - GitHub job `name`, stable across workflow-run attempts.
 * @returns The budget key for that pair.
 * @category utilities
 * @since 0.0.0
 */
export const yeetMonitorRerunKey: {
  (jobName: string): (headSha: string) => string;
  (headSha: string, jobName: string): string;
} = dual(2, (headSha: string, jobName: string): string => `${headSha}#${jobName}`);

/**
 * Build the job-scoped rerun command for one failing job.
 *
 * **Gotchas**
 *
 * Job-scoped on purpose. `gh run rerun <runId> --failed` reruns every failed
 * job in the run, so a genuine red sharing the run with a flake would be
 * re-executed as a side effect of the flake's allowance.
 *
 * **Example** (Build the job-scoped rerun)
 *
 * ```ts
 * import { yeetMonitorRerunCommand } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetMonitorRerunCommand(991))
 * ```
 *
 * @param databaseId - GitHub job `databaseId` to rerun.
 * @returns The `gh run rerun --job` invocation.
 * @category utilities
 * @since 0.0.0
 */
export const yeetMonitorRerunCommand = (databaseId: number): string => `gh run rerun --job ${databaseId}`;

/**
 * A batch of job decisions paired with the budget they left behind.
 */
interface YeetMonitorRerunPlan {
  readonly budget: YeetMonitorRerunBudget;
  readonly decisions: ReadonlyArray<YeetMonitorJobDecision>;
}

/**
 * Decide, for every red job at one head SHA, whether to rerun it.
 *
 * **Details**
 *
 * The one pure decision in the merge loop, and the reason "one rerun per job
 * per SHA" is a property rather than a hope: the returned budget is the input
 * budget plus every key this call approved, so feeding it back is the only way
 * to keep looping and a second call over the same SHA and job name can only
 * return `rerun-spent`.
 *
 * **Gotchas**
 *
 * The budget key is `(headSha, job.name)`, so the refusal holds across the new
 * `databaseId` the rerun's own attempt produces — see `yeetMonitorRerunKey`.
 * The approved `command` still targets `job.databaseId`, which is the only
 * thing `gh run rerun --job` can address.
 *
 * **Example** (Approve one rerun, then refuse the second)
 *
 * ```ts
 * import { emptyYeetMonitorRerunBudget, planYeetMonitorReruns, YeetMonitorFailedJob } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const job = YeetMonitorFailedJob.make({ databaseId: 991, name: "Check", flakeClass: O.some("ci-timeout") })
 * const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [job])
 * const second = planYeetMonitorReruns(first.budget, "abc123", [job])
 * console.log(second.decisions[0]?.status)
 * ```
 *
 * @param budget - Reruns already spent in this session.
 * @param headSha - Head SHA the red jobs ran against.
 * @param jobs - Classified red jobs for that SHA.
 * @returns One decision per job plus the budget after the batch.
 * @category utilities
 * @since 0.0.0
 */
export const planYeetMonitorReruns: {
  (
    headSha: string,
    jobs: ReadonlyArray<YeetMonitorFailedJob>
  ): (budget: YeetMonitorRerunBudget) => YeetMonitorRerunPlan;
  (budget: YeetMonitorRerunBudget, headSha: string, jobs: ReadonlyArray<YeetMonitorFailedJob>): YeetMonitorRerunPlan;
} = dual(
  3,
  (budget: YeetMonitorRerunBudget, headSha: string, jobs: ReadonlyArray<YeetMonitorFailedJob>): YeetMonitorRerunPlan =>
    A.reduce(jobs, { budget, decisions: A.empty<YeetMonitorJobDecision>() }, (plan, job) =>
      job.logPending
        ? {
            budget: plan.budget,
            decisions: A.append(
              plan.decisions,
              YeetMonitorAwaitingLog.make({ databaseId: job.databaseId, name: job.name })
            ),
          }
        : !job.runCompleted && O.isSome(job.flakeClass)
          ? {
              budget: plan.budget,
              decisions: A.append(
                plan.decisions,
                YeetMonitorAwaitingRun.make({ databaseId: job.databaseId, name: job.name })
              ),
            }
          : O.match(job.flakeClass, {
              onNone: () => ({
                budget: plan.budget,
                decisions: A.append(
                  plan.decisions,
                  YeetMonitorNeedsCodeFix.make({ databaseId: job.databaseId, name: job.name })
                ),
              }),
              onSome: (flakeClass) => {
                const key = yeetMonitorRerunKey(headSha, job.name);
                return HashSet.has(plan.budget, key)
                  ? {
                      budget: plan.budget,
                      decisions: A.append(
                        plan.decisions,
                        YeetMonitorRerunSpent.make({ databaseId: job.databaseId, flakeClass, name: job.name })
                      ),
                    }
                  : {
                      budget: HashSet.add(plan.budget, key),
                      decisions: A.append(
                        plan.decisions,
                        YeetMonitorRerunJob.make({
                          command: yeetMonitorRerunCommand(job.databaseId),
                          databaseId: job.databaseId,
                          flakeClass,
                          name: job.name,
                        })
                      ),
                    };
              },
            })
    )
);

const isGithubJobShapeClass = S.is(GithubJobShapeClass);

/**
 * Append the observed mechanism when the matched class is a shape class.
 *
 * The class name says what shape was seen; the evidence says what that shape
 * has historically meant, which is what decides whether an operator
 * investigates or waits out the rerun. Log fingerprints carry their evidence in
 * the log the operator can already read, so they get no suffix.
 *
 * @param flakeClass - The class the failing job matched.
 * @returns A parenthesized mechanism, or the empty string for log classes.
 */
const flakeEvidenceSuffix = (flakeClass: YeetMonitorFlakeClass): string =>
  isGithubJobShapeClass(flakeClass) ? ` (${githubJobShapeEvidence(flakeClass)})` : Str.empty;

/**
 * Render one merge-loop job decision as an operator line.
 *
 * **Example** (Render a refused red)
 *
 * ```ts
 * import { renderYeetMonitorJobDecision, YeetMonitorNeedsCodeFix } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(renderYeetMonitorJobDecision(YeetMonitorNeedsCodeFix.make({ databaseId: 991, name: "Check" })))
 * ```
 *
 * @param decision - The decision to render.
 * @returns A single-line operator string.
 * @category formatting
 * @since 0.0.0
 */
export const renderYeetMonitorJobDecision = (decision: YeetMonitorJobDecision): string =>
  Match.value(decision).pipe(
    Match.discriminator("status")(
      "rerun",
      (value) =>
        `[yeet] ${value.name}: ${value.flakeClass} flake fingerprint matched${flakeEvidenceSuffix(value.flakeClass)}; rerunning once -> ${value.command}`
    ),
    Match.discriminator("status")(
      "rerun-spent",
      (value) =>
        `[yeet] ${value.name}: ${value.flakeClass} matched again at this SHA; rerun budget spent, needs attention`
    ),
    Match.discriminator("status")(
      "needs-code-fix",
      (value) => `[yeet] ${value.name}: red with no known flake fingerprint; needs code fix`
    ),
    Match.discriminator("status")(
      "awaiting-log",
      (value) =>
        `[yeet] ${value.name}: red; failing-step log not available yet (run still in progress), reclassifying next poll`
    ),
    Match.discriminator("status")(
      "awaiting-run",
      (value) =>
        `[yeet] ${value.name}: known flake matched, but the parent run is still active; deferring rerun to the next poll`
    ),
    Match.exhaustive
  );

/**
 * Read the terminal merge-loop state out of a `gh pr view` state string.
 *
 * **Example** (Recognize a merged pull request)
 *
 * ```ts
 * import { yeetMonitorTerminalState } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * console.log(yeetMonitorTerminalState(O.some("MERGED")))
 * ```
 *
 * @param state - `gh pr view --json state` value, when it was read.
 * @returns The terminal state, or `None` while the pull request is still open.
 * @category predicates
 * @since 0.0.0
 */
export const yeetMonitorTerminalState: (state: O.Option<string>) => O.Option<YeetMonitorTerminalState> = flow(
  O.map(Str.toUpperCase),
  O.flatMap((value) =>
    value === "MERGED"
      ? O.some(YeetMonitorTerminalState.Enum.merged)
      : value === "CLOSED"
        ? O.some(YeetMonitorTerminalState.Enum.closed)
        : O.none()
  )
);

// One job of `GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs`, the REST
// list `gh run view --json jobs` projected; `id` is gh's `databaseId`.
class GhMonitorRunJob extends S.Opaque<GhMonitorRunJob, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.Finite,
    name: S.String,
    status: S.String,
    conclusion: S.NullOr(S.String),
    steps: S.Array(GithubJobStepRecord).pipe(
      S.withConstructorDefault(Effect.succeed(A.empty<GithubJobStepRecord>())),
      S.withDecodingDefaultTypeKey(Effect.succeed(A.empty<GithubJobStepRecord>()))
    ),
  }).pipe(
    $I.annoteSchema("GhMonitorRunJob", {
      description: "One job of a workflow run's REST job list, as the yeet merge loop reads it.",
    })
  )
) {}

const decodeGhMonitorRunJobs = S.decodeUnknownEffect(S.Array(GhMonitorRunJob));

const monitorJobRecord = (job: GhMonitorRunJob): GithubJobRecord =>
  GithubJobRecord.make({
    conclusion: job.conclusion,
    databaseId: job.id,
    name: job.name,
    status: job.status,
    steps: job.steps,
  });

type MonitorGithub = GitHubClient | Repo;

const jobIsRed = (job: GithubJobRecord): boolean =>
  O.exists(githubConclusion(job.conclusion), (conclusion) =>
    A.contains(["failure", "timed_out", "cancelled"], conclusion)
  );

// Every job of one run, every page; a failed or undecodable read is no jobs.
const runJobs = Effect.fn("YeetMonitorLoop.runJobs")(function* (
  runDatabaseId: number
): Effect.fn.Return<ReadonlyArray<GithubJobRecord>, never, MonitorGithub> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client
    .paginate("GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs", { owner, repo, run_id: runDatabaseId })
    .pipe(
      Effect.flatMap(decodeGhMonitorRunJobs),
      Effect.map(A.map(monitorJobRecord)),
      Effect.orElseSucceed(A.empty<GithubJobRecord>)
    );
});

// A whole-job log routinely runs to megabytes. The failing-step region is cut
// out of the complete text afterwards, so the read must not stop where the
// repo-run bound would; a log past this bound reads as unreadable.
const jobEndpointLogMaxChars = 64 * 1024 * 1024;

const unreadableJobLog = { exitCode: 1, output: Str.empty, truncated: false };

/**
 * How a failed job's failing-step log was read.
 *
 * **Details**
 *
 * `LogFailed` is `gh run view --job <id> --log-failed`'s answer: `output` is
 * its text with the GitHub decoration stripped and `raw` the text as served.
 * `EndpointRegion` is the per-job logs endpoint's whole-job log (`raw`) with
 * its failing step cut out (`region`); `truncated` says the region overruns
 * the repo-run capture bound. `EndpointUnbounded` is an endpoint log whose
 * failing step could not be bounded. `Unreadable` is a refused `gh` read whose
 * endpoint read failed or overran 64 MiB.
 *
 * **Example** (Read an unbounded log)
 *
 * ```ts
 * import { YeetJobLogRead } from "@beep/repo-cli/test/Yeet"
 *
 * const read = YeetJobLogRead.cases.EndpointUnbounded.make({ raw: "no error marker" })
 * console.log(read._tag) // "EndpointUnbounded"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetJobLogRead = S.TaggedUnion({
  LogFailed: { exitCode: S.Int, output: S.String, truncated: S.Boolean, raw: S.String },
  EndpointRegion: { region: S.String, truncated: S.Boolean, raw: S.String },
  EndpointUnbounded: { raw: S.String },
  Unreadable: {},
}).pipe(
  $I.annoteSchema("YeetJobLogRead", {
    description:
      "A failed job's log as gh --log-failed or the per-job logs endpoint served it, or why it was not read.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type YeetJobLogRead = typeof YeetJobLogRead.Type;

/**
 * Read a failed job's failing-step log: `gh --log-failed` first, then the
 * per-job logs endpoint.
 *
 * **Details**
 *
 * `gh run view --job <id> --log-failed` is asked first and keeps its existing
 * reading (KEEP: gh slices the failing steps out of the run's log archive, a
 * reading no kit member has). It refuses (non-zero exit) while the parent run
 * is still in progress ("run … is still in progress; logs will be available
 * when it is complete") — a `gh` restriction, not a GitHub one — so any
 * failure falls back to the per-job endpoint
 * (`GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs`) through
 * `GitHubClient`, which serves a completed job's log mid-run. The endpoint's
 * failing step is cut out by {@link isolateYeetMonitorJobLogFailure} and held
 * to the primary read's bound, so a job reads the same mid-run as it will
 * after. The merge loop and `beep ci failures` both read logs through this
 * route.
 *
 * **Example** (Build the read)
 *
 * ```ts
 * import { readYeetFailedJobLog } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readYeetFailedJobLog(".", 991))) // true
 * ```
 *
 * @param repoRoot - The checkout `gh` runs in.
 * @param jobDatabaseId - GitHub's numeric id for the failed job, as the jobs listing gives it.
 * @returns How the log was read.
 * @category use-cases
 * @since 0.0.0
 */
export const readYeetFailedJobLog = Effect.fn("YeetMonitorLoop.readFailedJobLog")(function* (
  repoRoot: string,
  jobDatabaseId: number
): Effect.fn.Return<
  YeetJobLogRead,
  never,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | MonitorGithub
> {
  // KEEP (D-15): gh cuts the failing steps out of the run's log archive (`--log-failed`).
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-15), reason above
  const primary = yield* runRepoCommandCaptureSplit(
    "gh",
    ["run", "view", "--job", `${jobDatabaseId}`, "--log-failed"],
    repoRoot
  ).pipe(Effect.orElseSucceed(() => unreadableJobLog));
  // Only the exit code says `gh` refused: a successful body may itself contain
  // "is still in progress" on some log line.
  if (primary.exitCode === 0 || primary.truncated) {
    return YeetJobLogRead.cases.LogFailed.make({
      exitCode: primary.exitCode,
      output: stripYeetMonitorLogDecoration(primary.output),
      truncated: primary.truncated,
      raw: primary.output,
    });
  }
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  const fallback = yield* client
    .requestDecoded(
      "GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs",
      { owner, repo, job_id: jobDatabaseId },
      S.String
    )
    .pipe(Effect.option);
  if (O.isNone(fallback) || fallback.value.length > jobEndpointLogMaxChars) {
    return YeetJobLogRead.cases.Unreadable.make({});
  }
  const raw = fallback.value;
  return O.match(isolateYeetMonitorJobLogFailure(raw), {
    onNone: () => YeetJobLogRead.cases.EndpointUnbounded.make({ raw }),
    onSome: (region) =>
      YeetJobLogRead.cases.EndpointRegion.make({
        region,
        truncated: region.length > repoRunOutputBound.maxChars,
        raw,
      }),
  });
});

const monitorJobLogOf: (read: YeetJobLogRead) => {
  readonly exitCode: number;
  readonly output: string;
  readonly truncated: boolean;
} = YeetJobLogRead.match({
  LogFailed: ({ exitCode, output, truncated }) => ({ exitCode, output, truncated }),
  EndpointRegion: ({ region, truncated }) => ({ exitCode: 0, output: region, truncated }),
  EndpointUnbounded: () => unreadableJobLog,
  Unreadable: () => unreadableJobLog,
});

/**
 * Classify one failed job, reading its record before reaching for its log.
 *
 * The shape fingerprints are consulted first because they are free — the record
 * is already in hand — and because a job the control plane killed before any
 * step concluded often has no fetchable log to classify from at all.
 *
 * When the shape proves nothing, the failing-step log decides; mid-run it
 * comes from the per-job endpoint (see `readFailedJobLog`). `--log-failed`
 * rather than `--log`: only the failing steps are relevant, and a whole-job log
 * routinely overruns the repo-run capture bound. A truncated or unavailable
 * capture yields `None`, which the planner reads as "needs code fix" — the
 * conservative direction — unless the parent run is still in progress, where
 * the same unavailable capture marks the job `logPending`: GitHub materializes
 * a completed job's log a few seconds after the job ends, so the next poll can
 * genuinely change the answer and nothing should be concluded from the lag.
 */
const classifyJob = Effect.fn("YeetMonitorLoop.classifyJob")(function* (
  context: RepoRunContext,
  job: GithubJobRecord,
  runCompleted: boolean
): Effect.fn.Return<
  YeetMonitorFailedJob,
  never,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | MonitorGithub
> {
  const shapeClass = detectGithubJobShapeClass(job);
  if (O.isSome(shapeClass)) {
    return YeetMonitorFailedJob.make({
      databaseId: job.databaseId,
      flakeClass: shapeClass,
      name: job.name,
      runCompleted,
    });
  }
  const read = yield* readYeetFailedJobLog(context.repoRoot, job.databaseId);
  const result = monitorJobLogOf(read);
  const logUnavailable = result.exitCode !== 0 || result.truncated;
  const flakeClass = logUnavailable ? O.none<YeetMonitorFlakeClass>() : classifyNormalizedLog(result.output);
  return YeetMonitorFailedJob.make({
    databaseId: job.databaseId,
    flakeClass,
    // A truncated capture is definitive evidence that the log is too large for
    // the classifier; polling again cannot make that same capture complete.
    // Only a failed fetch can still be the short materialization lag we defer.
    logPending: result.exitCode !== 0 && !result.truncated && !runCompleted,
    name: job.name,
    runCompleted,
  });
});

/**
 * Collect and classify the current head's red jobs, mid-run included.
 *
 * **Details**
 *
 * Selection is job-level, not run-level: the candidates are the current head's
 * concluded-failed runs *and* its still-running ones, because a completed red
 * job inside an in-progress run is exactly the early signal the merge loop
 * exists to surface — waiting for the run's own conclusion used to cost the
 * whole remaining workflow duration. Jobs without a terminal red conclusion
 * are ignored, so an in-progress run contributes only what has actually
 * failed.
 *
 * **Example** (Build the collector effect)
 *
 * ```ts
 * import { collectYeetMonitorFailedJobs } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(Effect.succeed(collectYeetMonitorFailedJobs))) // true
 * ```
 *
 * @param context - Yeet run context naming the branch and repo root.
 * @param headSha - The head SHA whose red jobs are collected.
 * @returns One classified record per red job at that head.
 * @category services
 * @since 0.0.0
 */
export const collectYeetMonitorFailedJobs = Effect.fn("YeetMonitorLoop.collectFailedJobs")(function* (
  context: RepoRunContext,
  headSha: string
): Effect.fn.Return<
  ReadonlyArray<YeetMonitorFailedJob>,
  never,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | MonitorGithub
> {
  const runs = yield* collectRemoteWorkflowRuns(context);
  const candidateRuns = A.filter(
    runs,
    (run) => run.headSha === headSha && (run.conclusion === "failure" || run.status !== "completed")
  );
  const jobs = yield* Effect.forEach(
    candidateRuns,
    (run) =>
      runJobs(run.databaseId).pipe(Effect.map(A.map((job) => ({ job, runCompleted: run.status === "completed" })))),
    { concurrency: 2 }
  );
  return yield* Effect.forEach(
    pipe(
      jobs,
      A.flatten,
      A.filter(({ job }) => jobIsRed(job))
    ),
    ({ job, runCompleted }) => classifyJob(context, job, runCompleted),
    { concurrency: 2 }
  );
});

// `gh run rerun --job <id>`'s REST twin: the job and the jobs that depend on it
// run again. One POST, never retried.
const rerunJob = Effect.fn("YeetMonitorLoop.rerunJob")(function* (
  databaseId: number
): Effect.fn.Return<void, never, MonitorGithub> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  const result = yield* client
    .requestDecoded(
      "POST /repos/{owner}/{repo}/actions/jobs/{job_id}/rerun",
      { owner, repo, job_id: databaseId },
      S.Unknown
    )
    .pipe(Effect.result);
  if (Result.isFailure(result)) {
    yield* Console.log(
      `[yeet] rerun of job ${databaseId} was rejected; leaving it red with its allowance spent to avoid an unbounded retry loop`
    );
  }
});

/**
 * Print one job decision and execute its rerun when it carries one.
 *
 * **Details**
 *
 * Known flakes inside an active parent run are deferred before reaching this
 * function. A rejected rerun against a completed run leaves the allowance
 * spent, because authentication, stale-job, and permission failures are
 * permanent until external state changes and must not become a polling loop.
 *
 * **Example** (Build the applier effect)
 *
 * ```ts
 * import { applyYeetMonitorJobDecision } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(Effect.succeed(applyYeetMonitorJobDecision))) // true
 * ```
 *
 * @param context - Yeet run context naming the repo root.
 * @param decision - The decision to report and, for `rerun`, execute.
 * @returns Nothing once the decision has been reported and any rerun attempted.
 * @category services
 * @since 0.0.0
 */
export const applyYeetMonitorJobDecision = Effect.fn("YeetMonitorLoop.applyDecision")(function* (
  decision: YeetMonitorJobDecision
): Effect.fn.Return<void, never, MonitorGithub> {
  yield* Console.log(renderYeetMonitorJobDecision(decision));
  if (decision.status !== "rerun") {
    return;
  }
  yield* rerunJob(decision.databaseId);
});

/**
 * Options for one `yeet monitor --until-merged` session.
 *
 * **Details**
 *
 * `onMerged` defaults to `executeSweep` from `internal/Sweep.ts` — the merged
 * path is the sweep, not a variant of it. The seam exists so a test can drive
 * the merged branch of the loop without a real clone to sweep, and so an
 * operator-authorized wrapper can substitute a plan-only run.
 */
interface YeetMonitorUntilMergedOptions {
  // Whether the loop runs attached or inside a detached proof job; absent is
  // detached. The porcelain sets it from `BEEP_YEET_JOB_ID`. An attached
  // until-ready loop ends with `wave` on the first new wake-set inbox row on its
  // pull request, or on a changed required red set on the same head; a detached
  // one keeps polling and `yeet job wait` carries the wave. `waveRerunCommand`
  // is the re-run the attached gate line names.
  readonly attachment?: YeetMonitorAttachment | undefined;
  // Under until-ready, binds the pull request to the detached job this loop
  // runs in, once per head right after the wave record is pinned to it. The
  // seam lets a test observe the order without a job record.
  readonly bindPullRequest?:
    | ((
        context: RepoRunContext,
        prNumber: number
      ) => Effect.Effect<
        void,
        never,
        | Digest.Digest
        | SecureRandom.SecureRandom
        | FileSystem.FileSystem
        | Path.Path
        | ChildProcessSpawner.ChildProcessSpawner
      >)
    | undefined;
  readonly closeout?: typeof runYeetAutomaticCloseout | undefined;
  readonly collectStatus?: typeof collectYeetStatus | undefined;
  // Under until-ready every poll turns new pull request comments into inbox rows
  // rather than replaying them (pr-event-awareness D13/D21/D32). `commentsSince`
  // starts the comment window: the monitor job's submit time, or the loop's
  // start when absent (an attached run). The `commentRows` seam lets a test
  // drive the consumer without a GitHub read.
  readonly commentRows?: typeof pollYeetPrCommentRows | undefined;
  readonly commentsSince?: string | undefined;
  // Under a detached until-ready loop, each new wave on the pull request whose
  // owner session is not live is escalated to the pr-wave notifier (goals/
  // yeet-pr-events W9). Absent, the loop escalates only inside a detached job
  // (`BEEP_YEET_JOB_ID`); the seam lets a test observe every escalation.
  readonly escalateWave?: typeof escalateYeetPrWave | undefined;
  readonly now?: Effect.Effect<DateTime.Utc> | undefined;
  readonly onMerged?:
    | ((
        context: RepoRunContext
      ) => Effect.Effect<
        unknown,
        YeetCommandError,
        SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
      >)
    | undefined;
  readonly policy?: YeetMonitorLoopPolicy | undefined;
  readonly pollInterval?: Duration.Duration | undefined;
  // A failed poll reads `GET /rate_limit` to tell a rate limit the status read
  // lost the text of, and to time the pause. Absent, the loop reads it as its
  // gh login; the seam lets a test decide the pause without a GitHub read.
  readonly readRateLimit?: Effect.Effect<YeetGithubRateLimitSnapshot, YeetCommandError | GitHubError> | undefined;
  // Runs once, on the first cycle only, under until-merged: the durable comment
  // stream is replayed from that mode's own position where the session starts,
  // not on every poll, because after that this loop is attached and nothing can
  // be missed. The seam exists so a test can prove the call without a GitHub read.
  readonly replayComments?: typeof replayYeetMonitorComments | undefined;
  readonly rulesetRead?: typeof readYeetRulesetRequiredContexts | undefined;
  readonly squashCommitlint?: typeof readMonitorSquashCommitlint | undefined;
  readonly waveRerunCommand?: string | undefined;
}

// The attached re-run when the porcelain names none: the canonical attached
// `--until-ready` recipe.
const defaultWaveRerunCommand = "bun run beep yeet monitor --until-ready";

// Inside a detached job, the job record learns the pull request only once the
// wave record is pinned to the head this loop observes. Binding earlier let
// `yeet job wait` read the previous head's rows, still live against the stale
// wave record, as a new wave the moment the job started. Outside a job this is
// a no-op, and a failed bind is reported, never fatal.
const bindMonitorJobPullRequest = (context: RepoRunContext, prNumber: number) =>
  updateProofJobBookkeeping(context.repoRoot, (launcher, jobId) => launcher.bindPullRequest(jobId, prNumber));

const renderMergeReadyGateDetail = (mergeReady: YeetMergeReady, reviewWindow: O.Option<YeetReviewWindow>): string =>
  O.match(mergeReady.failing, {
    onNone: () =>
      "[yeet] merge-ready: yes; every hard criterion is green and the review window has elapsed; re-read the review threads, then merge",
    onSome: (failing) =>
      `[yeet] not merge-ready: blocked on ${failing}${renderYeetReviewWindowHold(mergeReady.failing, reviewWindow)}`,
  });

const renderMergeReadyGate = (snapshot: YeetStatusSnapshot): string =>
  pipe(
    snapshot.mergeReady,
    O.match({
      onNone: () => "[yeet] merge readiness is unknown; the PR could not be read",
      onSome: (mergeReady) => renderMergeReadyGateDetail(mergeReady, snapshot.remote.reviewWindow),
    })
  );

// `settleClockMs` is the origin of `waitedMs`: the first observation of the
// head, moved forward whenever the heavy admission verdict flips so time spent
// held never counts toward the settle budget (ttc B8). `changedPaths` is the
// merge-base diff read once per head; `families` are the gated families folded
// from the ruleset; `admission` is re-decided every poll from the snapshot's
// labels, the only admission input that changes without a push.
const monitorHeadStateFamiliesDefault = A.empty<YeetGatedContextFamily>();
const monitorHeadStateChangedPathsDefault = A.empty<string>();
const monitorHeadStateRegisteredDefault = HashSet.empty<string>();
const monitorHeadStateConflictCorruptNoticedDefault = HashSet.empty<number>();
const MonitorSquashCommitlint = S.Struct({
  facts: S.Option(SquashPullRequestFacts),
  verdict: SquashCommitlintVerdict,
}).pipe(
  $I.annoteSchema("MonitorSquashCommitlint", {
    description: "Squash commitlint input and verdict for the current pull request head.",
  })
);

class MonitorHeadState extends S.Opaque<MonitorHeadState, { readonly brand: unique symbol }>()(
  S.Struct({
    timeline: YeetHeadTimeline,
    squashCommitlint: MonitorSquashCommitlint.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    firstObservedMs: S.Finite,
    settleClockMs: S.Finite,
    expected: YeetRulesetRequiredContexts.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    families: S.Array(YeetGatedContextFamily).pipe(
      S.withConstructorDefault(Effect.succeed(monitorHeadStateFamiliesDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(monitorHeadStateFamiliesDefault))
    ),
    changedPaths: S.Array(S.String).pipe(
      S.withConstructorDefault(Effect.succeed(monitorHeadStateChangedPathsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(monitorHeadStateChangedPathsDefault))
    ),
    admission: HeavyAdmission.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    // Every check name ever reported for this head: an absent one later is pending, not missing.
    registered: S.HashSet(S.String).pipe(
      S.withConstructorDefault(Effect.succeed(monitorHeadStateRegisteredDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(monitorHeadStateRegisteredDefault))
    ),
    announcedRow: S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    // The head's open P0 base-conflict row (until-ready only): the id of the
    // latest conflict generation, written once when that conflict is first read
    // and reset when a `cleared` ack closes it, so a conflict that returns on
    // the same head writes the next generation.
    conflictRow: S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    // Whether this loop already knows the head's conflict row, from writing it or
    // from an inbox lookup, so a restarted loop recalls it once, not every poll.
    conflictRecalled: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    // Whether this loop already said why a conflict on this head writes no row
    // (its generation carries another ack kind than `cleared`): once per head.
    conflictAckNoticed: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    // The conflict generations on this head whose ack receipt does not decode
    // and that this loop already named: the walk passes them silently on every
    // conflicted poll, so each is said once per head.
    conflictCorruptNoticed: S.HashSet(S.Int).pipe(
      S.withConstructorDefault(Effect.succeed(monitorHeadStateConflictCorruptNoticedDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(monitorHeadStateConflictCorruptNoticedDefault))
    ),
    // Whether the wave record has been pinned to this head (until-ready only);
    // a new head starts unpinned, so the first converging poll supersedes.
    wavePinned: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    // The red set the last conclusive triage classified on this head; the same
    // set again skips the failed-job and log reads (the loop polls through reds).
    triagedReds: S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    // The required red set an attached until-ready loop takes as already known
    // on this head, set when the head is pinned: the key an earlier monitor
    // stamped for it, or else this loop's first observation. A red set that
    // names a red beyond it is a new wave even if its row id was already there.
    waveRedSet: S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    verdict: YeetSettleVerdict.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("MonitorHeadState", {
      description:
        "Cached ruleset, gated families, merge-base diff, admission, and first observations for the current head.",
    })
  )
) {}

const decideMonitorAdmission = (snapshot: YeetStatusSnapshot, changedPaths: ReadonlyArray<string>): HeavyAdmission =>
  decideHeavyAdmission(
    HeavyAdmissionEvent.make({
      eventName: "pull_request",
      labels: snapshot.remote.labels,
      headRepository: snapshot.remote.isCrossRepository === true ? "fork" : "beep-effect/beep-effect",
      draft: snapshot.remote.isDraft ?? false,
      changedPaths,
    })
  );

// The committer date of one commit (`GitHubCommit.get` projects it away).
const CommitCommitterDate = S.Struct({
  commit: S.Struct({ committer: S.NullOr(S.Struct({ date: S.String.pipe(S.NullOr, S.optionalKey) })) }),
});

/**
 * Read when a head was committed, the stand-in for its push instant in the
 * loop's head timeline.
 *
 * **Details**
 *
 * One REST commit read (`GET /repos/{owner}/{repo}/commits/{ref}`, what
 * `gh api ... --jq .commit.committer.date` asked); `GitHubCommit.get` projects
 * the committer date away, so the read decodes its own schema. A failed read, or
 * a date that is not an instant, is `None`.
 *
 * **Example** (Build the read)
 *
 * ```ts
 * import { readYeetMonitorPushedAt } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readYeetMonitorPushedAt("abc1234def"))) // true
 * ```
 *
 * @param headSha - The head commit.
 * @returns The committer date as an ISO instant, or `None`; never fails.
 * @category services
 * @since 0.0.0
 */
export const readYeetMonitorPushedAt = Effect.fn("YeetMonitorLoop.readPushedAt")(function* (
  headSha: string
): Effect.fn.Return<O.Option<string>, never, MonitorGithub> {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  return yield* client
    .requestDecoded("GET /repos/{owner}/{repo}/commits/{ref}", { owner, repo, ref: headSha }, CommitCommitterDate)
    .pipe(
      Effect.map((commit) =>
        pipe(
          O.fromNullishOr(commit.commit.committer?.date),
          O.flatMap((date) => DateTime.make(Str.trim(date))),
          O.map(DateTime.formatIso)
        )
      ),
      Effect.orElseSucceed(O.none<string>)
    );
});

class MonitorPoll extends S.Opaque<MonitorPoll, { readonly brand: unique symbol }>()(
  S.Struct({
    budget: S.HashSet(S.String),
    head: MonitorHeadState.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    terminal: YeetMonitorTerminalState.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    failure: YeetCommandError.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    // Whether this tick replayed the durable comment stream. The loop keeps
    // its first cycle open until a tick reports true, so a failed read or a
    // read without a pull request number cannot spend the one replay.
    replayed: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("MonitorPoll", {
      description: "One loop tick, retaining per-head state across recoverable read failures.",
    })
  )
) {}

const requiredName = (snapshot: YeetStatusSnapshot, verdict: O.Option<YeetSettleVerdict>, name: string): boolean =>
  A.some(snapshot.remote.checks, (check) => check.required && check.name === name) ||
  yeetSettleCensusRequires(verdict, name);

const bindRequiredCensus = (snapshot: YeetStatusSnapshot, verdict: YeetSettleVerdict): YeetStatusSnapshot => {
  if (
    !A.some(
      snapshot.remote.checks,
      (check) => check.outcome === "fail" && requiredName(snapshot, O.some(verdict), check.name)
    )
  ) {
    return snapshot;
  }
  return YeetStatusSnapshot.make({
    ...snapshot,
    mergeReady: O.map(snapshot.mergeReady, (ready) => {
      const criteria = YeetMergeReadyCriteria.make({ ...ready.criteria, requiredChecksGreen: false });
      const failing = A.findFirst(
        YeetMergeReadyCriterion.literals,
        (criterion) => !mergeReadyCriterionHolds(criteria, criterion)
      );
      return YeetMergeReady.make({ ready: false, criteria, failing });
    }),
  });
};

// The one base-conflict reading per poll: the settle wait names it, and under
// until-ready the same reading writes and clears the head's conflict row.
const monitorBaseConflict = (snapshot: YeetStatusSnapshot): boolean =>
  yeetBaseConflictFor(
    O.fromUndefinedOr(snapshot.remote.mergeable),
    O.fromUndefinedOr(snapshot.remote.mergeStateStatus)
  );

// The ref that conflict is with: the pull request's own base, which for a stack
// layer is the parent's branch and not the run's trunk.
const monitorConflictBase = (context: RepoRunContext, snapshot: YeetStatusSnapshot): string =>
  yeetConflictBaseFor(O.fromUndefinedOr(snapshot.remote.baseRefName), context.base);

// The settle rule reads only name, outcome, and required; the status snapshot
// carries each check's whole record for the inbox capsule.
const settleChecksOf = (snapshot: YeetStatusSnapshot): ReadonlyArray<YeetSettleCheck> =>
  A.map(snapshot.remote.checks, (check) =>
    YeetSettleCheck.make({ name: check.name, outcome: check.outcome, required: check.required })
  );

// One head's push → row → ack line (pr-event-awareness W1), printed when the
// loop leaves a head it never announced ready and beside the final gate line.
const reportMonitorPushToAck = Effect.fn("YeetMonitorLoop.reportPushToAck")(function* (
  context: RepoRunContext,
  timeline: YeetHeadTimeline,
  snapshot: YeetStatusSnapshot
) {
  const joined = yield* loadYeetPushToAckTimeline(
    context.repoRoot,
    timeline,
    O.fromUndefinedOr(snapshot.remote.number)
  );
  yield* Console.log(`[yeet] ${renderYeetPushToAckTimeline(joined)}`);
});

class MonitorObservation extends S.Opaque<MonitorObservation, { readonly brand: unique symbol }>()(
  S.Struct({
    snapshot: YeetStatusSnapshot,
    poll: MonitorPoll,
    at: S.String,
    millis: S.Finite,
  }).pipe(
    $I.annoteSchema("MonitorObservation", { description: "Status, head state, and clock at one monitor observation." })
  )
) {}

const observeMonitorHead = Effect.fn("YeetMonitorLoop.observeHead")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation
) {
  const { snapshot, poll, at, millis } = observation;
  const headSha = snapshot.remote.headSha;
  if (O.isNone(headSha)) return observation;
  if (O.exists(poll.head, (head) => head.timeline.headSha === headSha.value)) return observation;
  const leaving = O.filter(poll.head, (head) => O.isNone(head.announcedRow));
  if (O.isSome(leaving)) {
    yield* reportMonitorPushToAck(context, leaving.value.timeline, snapshot);
  }
  const oldRow = O.flatMap(poll.head, (head) => head.announcedRow);
  if (O.isSome(oldRow)) {
    yield* writeYeetAckReceipt(
      context.repoRoot,
      YeetAckReceipt.make({
        id: oldRow.value,
        ackedAt: at,
        resolution: YeetAckFixResolution.make({ sha: headSha.value }),
      })
    );
  }
  const expected = yield* (options.rulesetRead ?? readYeetRulesetRequiredContexts)(context);
  const head = MonitorHeadState.make({
    timeline: YeetHeadTimeline.make({
      headSha: headSha.value,
      firstObservedAt: at,
      pushedAt: yield* readYeetMonitorPushedAt(headSha.value),
    }),
    firstObservedMs: millis,
    settleClockMs: millis,
    expected,
    families: O.match(expected, { onNone: A.empty<YeetGatedContextFamily>, onSome: yeetGatedFamiliesFor }),
    changedPaths: yield* readYeetChangedPaths(context),
  });
  // A new head is a push the review lane counts (ruling 81); best effort.
  if (snapshot.remote.number !== undefined) {
    yield* recordYeetReviewLaneRows(context.repoRoot, [
      ReviewLaneHeadRow.make({
        schemaVersion: YEET_REVIEW_LANE_SCHEMA_VERSION,
        prNumber: snapshot.remote.number,
        branch: context.branch,
        recordedAt: at,
        headSha: headSha.value,
        pushedAt: head.timeline.pushedAt,
        observedAt: at,
      }),
    ]);
  }
  return MonitorObservation.make({ ...observation, poll: MonitorPoll.make({ ...poll, head: O.some(head) }) });
});

const statusWatchThreads = (
  threads: O.Option<ReadonlyArray<YeetStatusReviewThread>>,
  state: YeetWatchThread["state"]
): ReadonlyArray<YeetWatchThread> =>
  pipe(
    O.getOrElse(threads, A.empty<YeetStatusReviewThread>),
    A.filter((thread) => Str.isNonEmpty(thread.threadId)),
    A.map((thread) => YeetWatchThread.make({ id: thread.threadId, state }))
  );

// The status snapshot narrowed to what convergence reads. The status gate
// already partitions threads with the watch's classifier, so its unresolved
// and follow-up lists are exactly the watch's outstanding states.
const monitorConvergeObservation = (snapshot: YeetStatusSnapshot): O.Option<YeetConvergeObservation> =>
  O.map(
    O.all({
      headSha: O.filter(snapshot.remote.headSha, Str.isNonEmpty),
      prNumber: O.fromUndefinedOr(snapshot.remote.number),
    }),
    ({ headSha, prNumber }) =>
      YeetConvergeObservation.make({
        checks: snapshot.remote.checks,
        headSha,
        mergeStateStatus: snapshot.remote.mergeStateStatus ?? "UNKNOWN",
        prNumber,
        threads: A.appendAll(
          statusWatchThreads(snapshot.remote.unresolvedThreads, "unresolved"),
          statusWatchThreads(snapshot.remote.followUpThreads, "resolved-follow-up")
        ),
      })
  );

const decodeUuidOption = S.decodeUnknownOption(UUID);

// The detached monitor job that writes a `cleared` receipt; both are absent
// when the loop runs attached.
const monitorJobAttribution = Effect.fn("YeetMonitorLoop.jobAttribution")(function* () {
  const configStringOption1 = yield* configStringOption(PROOF_JOB_ENV.jobId);
  const jobId = O.flatMap(configStringOption1, decodeUuidOption);
  const configStringOption2 = yield* configStringOption(PROOF_JOB_ENV.jobUnit);
  const unit = O.filter(configStringOption2, Str.isNonEmpty);
  return { jobId, unit };
});

// The row id of the head's latest conflict generation; `None` when the
// generation walk fails.
const monitorConflictRowId = (repoRoot: string, observed: YeetConvergeObservation) =>
  yeetBaseConflictGeneration(repoRoot, observed).pipe(
    Effect.flatMap((generation) =>
      yeetBaseConflictRowId({ generation, headSha: observed.headSha, prNumber: observed.prNumber })
    ),
    Effect.option
  );

// A restarted monitor has no memory of the head's conflict row. It recalls the
// latest generation's row when the inbox still holds it unacked: on the head's
// first positively mergeable poll, so a conflict that cleared while no monitor
// watched it can still be cleared, and on a conflicted poll whose dispatch
// found that row already written. Every earlier generation is already
// consumed (acked `cleared`, or with a receipt that does not decode), so only
// the latest is ever recalled, and only it is cleared. The first poll after a
// restart often reads UNKNOWN while GitHub recomputes, so the recall waits for
// a conclusive read instead of the first poll.
const recallMonitorConflictRow = Effect.fn("YeetMonitorLoop.recallConflictRow")(function* (
  repoRoot: string,
  observed: YeetConvergeObservation
) {
  const id = yield* monitorConflictRowId(repoRoot, observed);
  if (O.isNone(id) || !(yield* yeetInboxHoldsRow(repoRoot, id.value))) return O.none<string>();
  const ack = yield* readYeetAckState(repoRoot, id.value);
  return ack.acked ? O.none<string>() : id;
});

// A conflicted poll that wrote no row and recalled none: when the latest
// generation's row carries a decodable ack receipt of another kind than
// `cleared` (an operator acked it wontfix, waived it, ...), the append skips
// that id, the recall ignores it, and only a `cleared` receipt moves the head
// to the next generation, so the conflict raises nothing until a push. Say so
// once per head; the caller keeps the flag. Returns whether the line printed.
const noticeMonitorConflictAck = Effect.fn("YeetMonitorLoop.noticeConflictAck")(function* (
  repoRoot: string,
  observed: YeetConvergeObservation
) {
  const id = yield* monitorConflictRowId(repoRoot, observed);
  if (O.isNone(id)) return false;
  const ack = yield* readYeetAckState(repoRoot, id.value);
  const receipt = O.filter(O.fromNullOr(ack.receipt), (value) => value.resolution.kind !== "cleared");
  if (O.isNone(receipt)) return false;
  yield* Console.error(
    `[yeet] base conflict on head ${Str.slice(0, 7)(observed.headSha)} raises no new row: ${id.value} carries a ${receipt.value.resolution.kind} ack receipt, not cleared, so this head writes no further conflict row; the next push re-arms it`
  );
  return true;
});

// The generation walk counts an undecodable-but-acked receipt as consumed and
// returns it without printing, because the walk runs from the dispatch, the
// recall, and the ack notice on every conflicted poll. Name each such receipt
// once per head and generation; the caller keeps the noticed set.
const noticeMonitorCorruptReceipts = Effect.fn("YeetMonitorLoop.noticeCorruptReceipts")(function* (
  observed: YeetConvergeObservation,
  walk: YeetBaseConflictWalk,
  noticed: HashSet.HashSet<number>
) {
  const fresh = A.filter(walk.corruptReceipts, (receipt) => !HashSet.has(noticed, receipt.generation));
  yield* Effect.forEach(
    fresh,
    (receipt) =>
      Console.error(
        `[yeet] base-conflict ack receipt ${receipt.path} does not decode; counting conflict generation ${receipt.generation} on head ${Str.slice(0, 7)(observed.headSha)} as consumed`
      ),
    { concurrency: 1, discard: true }
  );
  return A.reduce(fresh, noticed, (acc, receipt) => HashSet.add(acc, receipt.generation));
});

// The conflict row's same-head clear (pr-event-awareness D17): the head read
// mergeable again without a push, so the loop acknowledges its own row, the
// latest conflict generation's (every earlier one already has its receipt),
// with a `cleared` receipt attributed to the monitor job. That receipt is what
// moves the head's next conflict to a new generation. A failed write keeps the
// row open and the next mergeable poll retries.
const clearMonitorConflictRow = Effect.fn("YeetMonitorLoop.clearConflictRow")(function* (
  repoRoot: string,
  id: string,
  observed: YeetConvergeObservation,
  snapshot: YeetStatusSnapshot,
  at: string
) {
  const attribution = yield* monitorJobAttribution();
  const written = yield* writeYeetAckReceipt(
    repoRoot,
    YeetAckReceipt.make({
      id,
      ackedAt: at,
      resolution: YeetAckClearedResolution.make({
        headSha: observed.headSha,
        mergeable: snapshot.remote.mergeable ?? "MERGEABLE",
        mergeStateStatus: snapshot.remote.mergeStateStatus ?? null,
        jobId: attribution.jobId,
        unit: attribution.unit,
      }),
    })
  ).pipe(
    Effect.as(true),
    Effect.catch((error) =>
      Console.error(`[yeet] failed to clear base-conflict row ${id}: ${error.message}; retrying next poll`).pipe(
        Effect.as(false)
      )
    )
  );
  if (written) {
    yield* Console.log(
      `[yeet] base conflict cleared on head ${Str.slice(0, 7)(observed.headSha)} without a push; row ${id} acked cleared`
    );
  }
  return written;
});

// The head's base-conflict row (pr-event-awareness D6/D17), from the same
// reading the settle wait uses. A conflict writes one P0 row per conflict
// generation on the head and joins it to the head's wave, so the fix push
// supersedes it with the rest of the wave. The same head read positively
// mergeable again clears it, and a conflict that returns on that head after
// the clear is the next generation: a new row and a new wave. The wait itself
// stays non-terminal and unbudgeted.
const convergeMonitorBaseConflict = Effect.fn("YeetMonitorLoop.convergeBaseConflict")(function* (
  context: RepoRunContext,
  observation: MonitorObservation,
  observed: YeetConvergeObservation,
  current: MonitorHeadState
) {
  const { snapshot, at } = observation;
  if (monitorBaseConflict(snapshot)) {
    if (O.isSome(current.conflictRow)) return current;
    const walk = yield* yeetBaseConflictWalk(context.repoRoot, observed).pipe(
      Effect.asSome,
      Effect.catch((error) =>
        Console.error(
          `[yeet] failed to derive the base-conflict generation for head ${Str.slice(0, 7)(observed.headSha)}: ${error.message}; retrying next poll`
        ).pipe(Effect.as(O.none<YeetBaseConflictWalk>()))
      )
    );
    const corruptNoticed = O.isSome(walk)
      ? yield* noticeMonitorCorruptReceipts(observed, walk.value, current.conflictCorruptNoticed)
      : current.conflictCorruptNoticed;
    const written = O.isSome(walk)
      ? yield* dispatchYeetBaseConflict(
          context.repoRoot,
          YeetBaseConflictCapsule.make({
            base: monitorConflictBase(context, snapshot),
            generation: walk.value.generation,
            headSha: observed.headSha,
            link: snapshot.remote.url ?? null,
            mergeable: snapshot.remote.mergeable ?? null,
            mergeStateStatus: snapshot.remote.mergeStateStatus ?? null,
            prNumber: observed.prNumber,
          }),
          at
        ).pipe(Effect.map(O.map((row) => row.id)))
      : O.none<string>();
    // `None` means this poll wrote nothing: the generation's row is already in
    // the inbox (a restarted loop), an ack receipt closes it, or the write
    // failed. Recall it only when it is live, so the guard above stops
    // re-dispatching and a later mergeable read clears it. A row closed by
    // another ack kind than `cleared` is not re-raised; the loop says so once.
    const open = O.isSome(written) ? written : yield* recallMonitorConflictRow(context.repoRoot, observed);
    const noticed =
      O.isNone(open) && !current.conflictAckNoticed
        ? yield* noticeMonitorConflictAck(context.repoRoot, observed)
        : current.conflictAckNoticed;
    return MonitorHeadState.make({
      ...current,
      conflictRow: open,
      conflictRecalled: true,
      conflictAckNoticed: noticed,
      conflictCorruptNoticed: corruptNoticed,
    });
  }
  const mergeable = yeetBaseMergeableFor(
    O.fromUndefinedOr(snapshot.remote.mergeable),
    O.fromUndefinedOr(snapshot.remote.mergeStateStatus)
  );
  if (!mergeable) return current;
  const open =
    O.isSome(current.conflictRow) || current.conflictRecalled
      ? current.conflictRow
      : yield* recallMonitorConflictRow(context.repoRoot, observed);
  const recalled = MonitorHeadState.make({ ...current, conflictRecalled: true });
  if (O.isNone(open)) return recalled;
  const cleared = yield* clearMonitorConflictRow(context.repoRoot, open.value, observed, snapshot, at);
  return MonitorHeadState.make({ ...recalled, conflictRow: cleared ? O.none() : open });
});

// The until-ready comment consumer's loop-scoped inputs: where the comment
// window starts, and the acting login once a read has named it. The login is
// read once per loop, not per poll; a failed read is retried on the next poll.
interface MonitorCommentConsumer {
  readonly actingLogin: Ref.Ref<O.Option<string>>;
  readonly since: string;
}

const monitorActingLogin = Effect.fn("YeetMonitorLoop.actingLogin")(function* (consumer: MonitorCommentConsumer) {
  const known = yield* Ref.get(consumer.actingLogin);
  if (O.isSome(known)) return known;
  const read = yield* readYeetMonitorActingLogin;
  yield* Ref.set(consumer.actingLogin, read);
  return read;
});

// The until-ready comment consumer (pr-event-awareness D13/D21/D32): each poll
// turns new top-level comments from people other than the acting login into P1
// `pr-comment` rows instead of printing them, from the mode's own watermark.
// Nothing here fails the loop: without a login, or on a failed read or append,
// the watermark holds and the next poll retries.
const convergeMonitorComments = Effect.fn("YeetMonitorLoop.convergeComments")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observed: YeetConvergeObservation,
  consumer: MonitorCommentConsumer,
  at: string
) {
  const actingLogin = yield* monitorActingLogin(consumer);
  if (O.isNone(actingLogin)) {
    return yield* Console.error(
      "[yeet] comment rows wait: gh could not name the acting login; the comment watermark holds and the next poll retries"
    );
  }
  const window = YeetPrCommentWindow.make({
    actingLogin: actingLogin.value,
    headSha: observed.headSha,
    prNumber: observed.prNumber,
    since: consumer.since,
  });
  const appended = yield* (options.commentRows ?? pollYeetPrCommentRows)(context, window, at).pipe(
    Effect.catch((error) =>
      Console.error(
        `[yeet] comment rows: ${error.message}; the comment watermark holds and the next poll retries`
      ).pipe(Effect.as(A.empty<YeetPrCommentRow>()))
    )
  );
  yield* Effect.forEach(
    appended,
    (row) =>
      Console.log(
        `[yeet] P1 pr-comment row ${row.id}: comment by @${row.capsule.author} on PR #${row.capsule.prNumber} ${row.capsule.link}`
      ),
    { concurrency: 1, discard: true }
  );
});

// Under until-ready the loop is the inbox producer (pr-event-awareness D2/D16):
// the first converging poll of each head pins the wave record to it, which
// supersedes the previous head's wave, and every poll converges the status
// snapshot and the new pull request comments into rows, then stamps the head's
// required red set on the record, after the rows, so a rerun that comes back
// red on the same head reaches both waiters as a new wave. That first poll then
// binds the pull request to a detached job, so the job's waiter first reads
// the inbox with the previous head's rows already superseded and this head's
// rows already written. Every step is idempotent and never fails the loop.
const convergeMonitorInbox = Effect.fn("YeetMonitorLoop.convergeInbox")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation,
  comments: MonitorCommentConsumer
) {
  if (!yeetMonitorPolicyConverges(options.policy ?? YeetUntilMergedPolicy.make({}))) return observation;
  const observed = monitorConvergeObservation(observation.snapshot);
  const head = observation.poll.head;
  if (O.isNone(observed) || O.isNone(head)) return observation;
  const pinning = !head.value.wavePinned;
  if (pinning) {
    yield* supersedeYeetDispatchState(
      context.repoRoot,
      observed.value.headSha,
      observed.value.prNumber,
      observation.at
    );
  }
  yield* convergeYeetInbox(context, observed.value, observation.at);
  const redSet = yeetWaveRedSetKey(observed.value.checks);
  const stamped = yield* stampYeetWaveRedSet(context.repoRoot, observed.value, redSet, observation.at);
  const conflicted = yield* convergeMonitorBaseConflict(context, observation, observed.value, head.value);
  yield* convergeMonitorComments(context, options, observed.value, comments, observation.at);
  if (pinning) {
    yield* (options.bindPullRequest ?? bindMonitorJobPullRequest)(context, observed.value.prNumber);
  }
  return MonitorObservation.make({
    ...observation,
    poll: MonitorPoll.make({
      ...observation.poll,
      head: MonitorHeadState.makeOption({
        ...conflicted,
        wavePinned: true,
        waveRedSet: pinning ? O.orElse(stamped, () => O.some(redSet)) : conflicted.waveRedSet,
      }),
    }),
  });
});

// Re-decide heavy admission from this poll's labels; a verdict flip is logged
// and restarts the settle clock so time spent held never counts (ttc B8).
const admitMonitorHead = Effect.fn("YeetMonitorLoop.admitHead")(function* (
  observation: MonitorObservation,
  current: MonitorHeadState
) {
  const admission = decideMonitorAdmission(observation.snapshot, current.changedPaths);
  const previousVerdict = O.map(current.admission, (value) => value.verdict);
  const flipped = O.exists(previousVerdict, (value) => value !== admission.verdict);
  if (flipped) {
    yield* Console.log(`[yeet] heavy admission: ${O.getOrThrow(previousVerdict)} → ${admission.verdict}`);
  }
  const recall = rememberRegistered(current.registered, settleChecksOf(observation.snapshot));
  if (A.isReadonlyArrayNonEmpty(recall.recalled)) {
    yield* Console.log(
      `[yeet] rollup: ${A.length(recall.recalled)} registered context(s) absent this poll, kept pending`
    );
  }
  return MonitorHeadState.make({
    ...current,
    admission: O.some(admission),
    registered: recall.registered,
    settleClockMs: flipped ? observation.millis : current.settleClockMs,
  });
});

const settleMonitorHead = (
  context: RepoRunContext,
  observation: MonitorObservation,
  current: MonitorHeadState,
  policy: YeetMonitorLoopPolicy
): YeetSettleVerdict =>
  deriveSettleVerdict(
    YeetSettleInput.make({
      expected: current.expected,
      checks: rememberRegistered(current.registered, settleChecksOf(observation.snapshot)).checks,
      closeoutBound: O.exists(observation.snapshot.mergeReady, (ready) => ready.criteria.closeoutRun),
      waitedMs: observation.millis - current.settleClockMs,
      timeoutMs: policy.settleTimeoutMs,
      families: current.families,
      admission: current.admission,
      baseConflict: monitorBaseConflict(observation.snapshot),
      conflictBase: O.some(monitorConflictBase(context, observation.snapshot)),
    })
  );

// The budget resumed (held → admitted, conflict cleared, rollup flap): time
// spent suspended must not expire the very next verdict, so the clock restarts
// and the verdict is derived again from zero. An admission flip already reset
// the clock this poll, in which case there is nothing further to resume.
const resumeMonitorSettleClock = Effect.fn("YeetMonitorLoop.resumeSettleClock")(function* (
  context: RepoRunContext,
  observation: MonitorObservation,
  current: MonitorHeadState,
  policy: YeetMonitorLoopPolicy
) {
  if (current.settleClockMs === observation.millis) return current;
  if (!yeetSettleClockReset(current.verdict, settleMonitorHead(context, observation, current, policy))) return current;
  yield* Console.log("[yeet] settle budget resumed; clock reset");
  return MonitorHeadState.make({ ...current, settleClockMs: observation.millis });
});

const closeoutMonitorHead = Effect.fn("YeetMonitorLoop.closeoutHead")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation,
  current: MonitorHeadState
) {
  const { poll } = observation;
  const closedOut = yield* (options.closeout ?? runYeetAutomaticCloseout)(context).pipe(Effect.result);
  if (Result.isFailure(closedOut)) {
    return Result.fail(MonitorPoll.make({ ...poll, failure: O.some(closedOut.failure) }));
  }
  const value3 = yield* options.now ?? DateTime.now;
  const at = DateTime.formatIso(value3);
  const timeline = yeetHeadTimelineStamp(O.getOrThrow(poll.head).timeline, "closeoutAt", at);
  const head = MonitorHeadState.makeOption({ ...current, timeline });
  const nextPoll = MonitorPoll.make({ ...poll, head });
  yield* Console.log(
    `[yeet] closeout: ${closedOut.success.report.issueCount} issue(s) for head ${Str.slice(0, 7)(current.timeline.headSha)}`
  );
  const reread = yield* collectMonitorStatus(context, options.collectStatus).pipe(Effect.result);
  if (Result.isFailure(reread)) {
    return Result.fail(MonitorPoll.make({ ...nextPoll, failure: O.some(reread.failure) }));
  }
  // A push during closeout must never lend the old head's census or stamps to the new head.
  if (!O.contains(reread.success.remote.headSha, current.timeline.headSha)) return Result.fail(nextPoll);
  const now = yield* options.now ?? DateTime.now;
  return Result.succeed(
    MonitorObservation.make({
      snapshot: reread.success,
      poll: nextPoll,
      at: DateTime.formatIso(now),
      millis: DateTime.toEpochMillis(now),
    })
  );
});

const readMonitorSquashCommitlint = Effect.fn("YeetMonitorLoop.readSquashCommitlint")(function* (
  context: RepoRunContext,
  facts: O.Option<SquashPullRequestFacts>
) {
  if (O.isNone(facts)) {
    return SquashCommitlintUnavailable.make({ detail: "the pull request title or description could not be read" });
  }
  return yield* readSquashCommitlint(context, facts.value, "github-default").pipe(
    Effect.map(({ verdict }) => verdict),
    Effect.catch((error) => Effect.succeed(SquashCommitlintUnavailable.make({ detail: error.message })))
  );
});

const checkMonitorSquashCommitlint = Effect.fn("YeetMonitorLoop.checkSquashCommitlint")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  snapshot: YeetStatusSnapshot,
  current: MonitorHeadState
) {
  const readiness = O.filter(
    snapshot.mergeReady,
    (ready) => ready.ready || deriveYeetReadyPendingFlip(snapshot.remote, ready)
  );
  if (O.isNone(readiness)) return { snapshot, current };
  const facts = pipe(
    O.all({
      number: O.fromUndefinedOr(snapshot.remote.number),
      title: O.fromUndefinedOr(snapshot.remote.title),
      body: O.fromUndefinedOr(snapshot.remote.body),
    }),
    O.map(({ number, title, body }) => SquashPullRequestFacts.make({ number, title, body: O.fromNullOr(body) }))
  );
  const cached = O.filter(
    current.squashCommitlint,
    (previous) => previous.verdict._tag !== "unavailable" && Equal.equals(previous.facts, facts)
  );
  const verdict = yield* O.match(cached, {
    onNone: () => (options.squashCommitlint ?? readMonitorSquashCommitlint)(context, facts),
    onSome: ({ verdict }) => Effect.succeed(verdict),
  });
  const next = MonitorHeadState.make({ ...current, squashCommitlint: O.some({ facts, verdict }) });
  if (verdict._tag === "pass") return { snapshot, current: next };
  const ready = readiness.value;
  const hold = `squash-commitlint: ${renderSquashCommitlintVerdict(verdict)}`;
  return {
    current: next,
    snapshot: YeetStatusSnapshot.make({
      ...snapshot,
      nextCommand: hold,
      mergeReady: YeetMergeReady.makeOption({
        ready: false,
        criteria: YeetMergeReadyCriteria.make({ ...ready.criteria, squashCommitlint: false }),
        failing: O.orElse(ready.failing, () => O.some(YeetMergeReadyCriterion.Enum["squash-commitlint"])),
      }),
    }),
  };
});

const stampMonitorReadiness = Effect.fn("YeetMonitorLoop.stampReadiness")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation,
  current: MonitorHeadState,
  verdict: YeetSettleVerdict
) {
  const { at, poll } = observation;
  const checked = yield* checkMonitorSquashCommitlint(
    context,
    options,
    bindRequiredCensus(observation.snapshot, verdict),
    current
  );
  let timeline = O.getOrThrow(poll.head).timeline;
  const firstRed = yeetFirstRed(checked.snapshot.remote.checks);
  if (O.isSome(firstRed)) {
    timeline = yeetHeadTimelineStampRed(timeline, firstRed.value);
  }
  if (O.exists(checked.snapshot.mergeReady, (ready) => ready.criteria.closeoutRun)) {
    timeline = yeetHeadTimelineStamp(timeline, "closeoutAt", at);
  }
  if (O.isNone(verdict.reason) && O.exists(checked.snapshot.mergeReady, (ready) => ready.ready)) {
    timeline = yeetHeadTimelineStamp(timeline, "readyAt", at);
  }
  yield* reportMonitorSettleTransition(current.verdict, verdict);
  const head = MonitorHeadState.makeOption({ ...checked.current, timeline, verdict: O.some(verdict) });
  const snapshot = YeetStatusSnapshot.make({ ...checked.snapshot, timeline: O.some(timeline) });
  return MonitorObservation.make({ ...observation, snapshot, poll: MonitorPoll.make({ ...poll, head }) });
});

const reportMonitorSettleTransition = Effect.fn("YeetMonitorLoop.reportSettleTransition")(function* (
  previous: O.Option<YeetSettleVerdict>,
  verdict: YeetSettleVerdict
) {
  const to = O.getOrNull(verdict.reason);
  if (O.isNone(previous)) {
    if (to !== null) {
      yield* Console.log(`[yeet] settle: ${to}`);
    }
    return;
  }
  const from = O.getOrNull(previous.value.reason);
  if (from !== to) {
    yield* Console.log(`[yeet] settle: ${from ?? "settled"} → ${to ?? "settled"}`);
  }
});

const settleAndCloseoutMonitorHead = Effect.fn("YeetMonitorLoop.settleAndCloseout")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation
) {
  if (O.isNone(observation.snapshot.remote.headSha)) return Result.succeed(observation);
  const admitted = yield* admitMonitorHead(observation, O.getOrThrow(observation.poll.head));
  const policy = options.policy ?? YeetUntilMergedPolicy.make({});
  const current = yield* resumeMonitorSettleClock(context, observation, admitted, policy);
  let verdict = settleMonitorHead(context, observation, current, policy);
  const timeline = verdict.settled
    ? yeetHeadTimelineStamp(current.timeline, "settledAt", observation.at)
    : current.timeline;
  let next = MonitorObservation.make({
    ...observation,
    poll: MonitorPoll.make({
      ...observation.poll,
      head: MonitorHeadState.makeOption({ ...current, timeline, verdict: O.some(verdict) }),
    }),
  });
  const terminal = yeetMonitorTerminalState(O.fromUndefinedOr(observation.snapshot.remote.state));
  if (O.isNone(terminal) && O.contains(verdict.reason, "closeout-pending")) {
    const closedOut = yield* closeoutMonitorHead(context, options, next, current);
    if (Result.isFailure(closedOut)) return closedOut;
    next = closedOut.success;
    verdict = settleMonitorHead(context, next, current, policy);
  }
  const stampMonitorReadiness4 = yield* stampMonitorReadiness(context, options, next, current, verdict);
  return Result.succeed(stampMonitorReadiness4);
});

const reportMonitorObservation = Effect.fn("YeetMonitorLoop.reportObservation")(function* (
  observation: MonitorObservation
) {
  yield* writeYeetStatusSnapshot(observation.snapshot);
  yield* Console.log(renderYeetStatusSummary(observation.snapshot));
  const verdict = O.flatMap(observation.poll.head, (head) => head.verdict);
  const detail = O.match(verdict, { onNone: () => "", onSome: (value) => `; ${renderYeetSettleDetail(value)}` });
  yield* Console.log(`${renderMergeReadyGate(observation.snapshot)}${detail}`);
  return detail;
});

const decideMonitorTerminal = Effect.fn("YeetMonitorLoop.decideTerminal")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation,
  detail: string
) {
  const { poll, snapshot } = observation;
  const terminals = yeetMonitorPolicyTerminals(options.policy ?? YeetUntilMergedPolicy.make({}));
  const terminal = yeetMonitorTerminalState(O.fromUndefinedOr(snapshot.remote.state));
  if (O.isSome(terminal)) {
    yield* Match.value(terminal.value).pipe(
      Match.when(
        "merged",
        Effect.fnUntraced(function* () {
          yield* Console.log("[yeet] pull request is MERGED; running the post-merge workspace sweep");
          yield* (options.onMerged ?? executeSweep)(context);
        })
      ),
      Match.orElse(() => Console.log("[yeet] pull request is CLOSED without merging; ending the merge loop"))
    );
    return MonitorPoll.makeOption({ ...poll, terminal: O.filter(terminal, (value) => HashSet.has(terminals, value)) });
  }
  const verdict = O.flatMap(poll.head, (head) => head.verdict);
  if (O.exists(verdict, (value) => O.contains(value.reason, "settle-timeout"))) {
    yield* Console.log(`[yeet] settle-timeout${detail}`);
    return MonitorPoll.makeOption({ ...poll, terminal: O.some("settle-timeout") });
  }
  return O.none<MonitorPoll>();
});

const announceMonitorReadiness = Effect.fn("YeetMonitorLoop.announceReadiness")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation
) {
  const { snapshot, poll, at } = observation;
  const { head } = poll;
  const verdict = O.flatMap(head, (value) => value.verdict);
  if (O.isNone(head)) return poll;
  if (!O.exists(verdict, (value) => O.isNone(value.reason))) return poll;
  if (!O.exists(snapshot.mergeReady, (ready) => ready.ready)) return poll;
  const current = head.value;
  if (O.isSome(current.announcedRow) || snapshot.remote.number === undefined) return poll;
  const capsule = YeetPrMergeReadyCapsule.make({
    headSha: current.timeline.headSha,
    prNumber: snapshot.remote.number,
    url: snapshot.remote.url ?? null,
    readyAt: O.getOrThrow(current.timeline.readyAt),
    pushedAt: O.getOrNull(current.timeline.pushedAt),
    settledAt: O.getOrNull(current.timeline.settledAt),
    closeoutAt: O.getOrNull(current.timeline.closeoutAt),
    pushToReadyMs: O.getOrNull(yeetPushToReadyMillis(current.timeline)),
  });
  const id = yield* yeetPrMergeReadyRowId(capsule);
  yield* appendYeetInboxRowOnce(
    context.repoRoot,
    YeetPrMergeReadyRow.make({
      capsule,
      checkout: context.repoRoot,
      id,
      severity: "P1",
      ts: at,
    })
  );
  // The announcement closes the rounds-to-ready window (ruling 81); best effort.
  yield* recordYeetReviewLaneRows(context.repoRoot, [
    ReviewLaneMergeReadyRow.make({
      schemaVersion: YEET_REVIEW_LANE_SCHEMA_VERSION,
      prNumber: snapshot.remote.number,
      branch: context.branch,
      recordedAt: at,
      headSha: current.timeline.headSha,
      at,
    }),
  ]);
  yield* Console.log(`${renderMergeReadyGate(snapshot)}; ${renderYeetHeadTimeline(current.timeline)}`);
  yield* reportMonitorPushToAck(context, current.timeline, snapshot);
  const terminals = yeetMonitorPolicyTerminals(options.policy ?? YeetUntilMergedPolicy.make({}));
  if (!HashSet.has(terminals, "ready")) {
    yield* Console.log(`[yeet] merge-ready announced for head ${Str.slice(0, 7)(current.timeline.headSha)}`);
  }
  return MonitorPoll.make({ ...poll, head: MonitorHeadState.makeOption({ ...current, announcedRow: O.some(id) }) });
});

// A settled head ends an until-ready loop on readiness, or — while the pull
// request is still a draft and the draft flag is its only blocker — on
// `ready-pending-flip` (push-first-publish D9). The loop never flips the draft.
const monitorReadyTerminal = (
  observation: MonitorObservation,
  policy: YeetMonitorLoopPolicy
): O.Option<YeetMonitorTerminalState> =>
  HashSet.has(yeetMonitorPolicyTerminals(policy), "ready") &&
  O.isSome(observation.snapshot.remote.headSha) &&
  O.exists(
    O.flatMap(observation.poll.head, (head) => head.verdict),
    (verdict) => O.isNone(verdict.reason)
  )
    ? O.flatMap(observation.snapshot.mergeReady, (ready) =>
        ready.ready
          ? O.some(YeetMonitorTerminalState.Enum.ready)
          : deriveYeetReadyPendingFlip(observation.snapshot.remote, ready)
            ? O.some(YeetMonitorTerminalState.Enum["ready-pending-flip"])
            : O.none()
      )
    : O.none();

// One head's red set as triage sees it: each failing check's name, job link and
// completion stamp. A rerun, a new red, or a re-reported result changes it. The
// wave record keys the same entries for the failing required checks only.
const monitorRedSetKey = (snapshot: YeetStatusSnapshot): string =>
  yeetRedSetKey(A.filter(snapshot.remote.checks, (check) => check.outcome === "fail"));

// Every red job is a needs-code-fix or a spent rerun: re-reading the same red
// set cannot decide anything new. Pending logs, active runs and a rerun just
// issued are not conclusive, so those keep being re-read.
const monitorTriageConclusive = (decisions: ReadonlyArray<YeetMonitorJobDecision>): boolean =>
  A.isReadonlyArrayNonEmpty(decisions) &&
  A.every(decisions, (decision) => decision.status === "needs-code-fix" || decision.status === "rerun-spent");

const triageMonitorReds = Effect.fn("YeetMonitorLoop.triageReds")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  observation: MonitorObservation
) {
  const { snapshot, poll } = observation;
  const { budget, head, replayed } = poll;
  const headSha = snapshot.remote.headSha;
  const policy = options.policy ?? YeetUntilMergedPolicy.make({});
  const readyTerminal = monitorReadyTerminal(observation, policy);
  const verdict = O.flatMap(head, (value) => value.verdict);
  if ((snapshot.remote.failingCheckCount ?? 0) === 0 || O.isNone(headSha)) {
    return MonitorPoll.make({ budget, head, terminal: readyTerminal, replayed });
  }
  // A red no longer ends the loop (pr-event-awareness D16), so the same red can
  // sit through many polls: once a triage of this red set was conclusive, skip
  // the run, job and failed-log reads until a rerun, a new red or a push moves it.
  const redSet = monitorRedSetKey(snapshot);
  if (O.exists(head, (value) => O.contains(value.triagedReds, redSet))) {
    return MonitorPoll.make({ budget, head, terminal: readyTerminal, replayed });
  }
  const failedJobs = yield* collectYeetMonitorFailedJobs(context, headSha.value);
  const plan = planYeetMonitorReruns(budget, headSha.value, failedJobs);
  yield* Effect.forEach(plan.decisions, (decision) => applyYeetMonitorJobDecision(decision), {
    concurrency: 1,
  });
  const requiredReds = A.filter(
    plan.decisions,
    (decision) =>
      (decision.status === "needs-code-fix" || decision.status === "rerun-spent") &&
      requiredName(snapshot, verdict, decision.name)
  );
  // A required red is not terminal (pr-event-awareness D16): under until-ready
  // the converged rows are the wave. A detached loop keeps polling for the fix
  // push; an attached one may stop on this poll with `wave`, so its line makes
  // no polling promise and the wave line that follows says it stopped.
  if (yeetMonitorPolicyConverges(policy) && A.isReadonlyArrayNonEmpty(requiredReds)) {
    yield* Console.log(
      `[yeet] required-red: ${A.join(
        A.map(requiredReds, (job) => job.name),
        ", "
      )}; not terminal under --until-ready: the wave is in the inbox${YeetMonitorAttachment.match(
        options.attachment ?? YeetMonitorAttachment.Enum.detached,
        {
          attached: () => Str.empty,
          detached: () => " and the loop keeps polling for the fix push",
        }
      )}`
    );
  }
  const triaged = monitorTriageConclusive(plan.decisions)
    ? O.map(head, (value) => MonitorHeadState.make({ ...value, triagedReds: O.some(redSet) }))
    : head;
  return MonitorPoll.make({ budget: plan.budget, head: triaged, terminal: readyTerminal, replayed });
});

// An attached until-ready loop has no job for `yeet job wait` to return on, so
// it hands the wave back itself: the first poll whose inbox holds a wake-set
// row on this pull request that was not there when the loop started, or whose
// required red set names a red beyond the one the head was pinned with, ends
// the loop with `wave` (exit 2). The row selection is the job wait's, with the
// ids the inbox held at loop start in place of the ids a wait returned. The
// rows stay unacknowledged. Readiness and the pull-request terminals win.
const returnOnMonitorWave = Effect.fn("YeetMonitorLoop.returnOnWave")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  snapshot: YeetStatusSnapshot,
  poll: MonitorPoll,
  scope: MonitorLoopScope
) {
  const prNumber = O.fromUndefinedOr(snapshot.remote.number);
  if (O.isSome(poll.terminal) || O.isNone(scope.waveBaseline) || O.isNone(prNumber)) return poll;
  const wave = yield* loadYeetPrWave(
    context.repoRoot,
    prNumber.value,
    scope.waveBaseline.value,
    O.flatMap(poll.head, (head) => head.waveRedSet)
  );
  if (O.isNone(wave)) return poll;
  yield* Console.log(
    renderYeetPrWaveLine(
      wave.value,
      YeetPrWaveReturn.Enum["attached-monitor"],
      options.waveRerunCommand ?? defaultWaveRerunCommand
    )
  );
  return MonitorPoll.make({ ...poll, terminal: O.some(YeetMonitorTerminalState.Enum.wave) });
});

// Loop-scoped inputs every poll reads: the comment consumer, and, for an
// attached until-ready loop only, the row ids the inbox held when the loop
// started, which never count as a new wave. A detached until-ready loop that
// escalates dead-owner waves keeps the rows and the red set it already
// escalated, so each wave is escalated once per loop.
interface MonitorLoopScope {
  readonly comments: MonitorCommentConsumer;
  readonly escalation: O.Option<MonitorWaveEscalation>;
  // The loop's one gh login, built on the first poll that reads GitHub.
  readonly github: Effect.Effect<Context.Context<YeetGithubServices>, YeetCommandError>;
  // The ledger's `/rate_limit` sampler, when the root bound one.
  readonly sampler: O.Option<MonitorSampler>;
  readonly waveBaseline: O.Option<HashSet.HashSet<string>>;
}

// A sample forked off a poll: the loop's scope interrupts it when the loop
// ends, and `inFlight` keeps at most one running at a time.
interface MonitorSampler {
  readonly inFlight: Ref.Ref<boolean>;
  readonly sampler: GithubRateLimitSamplerShape;
  readonly scope: Scope.Scope;
}

const MONITOR_SAMPLE_TIMEOUT = Duration.seconds(30);

// Sample the loop login's identity when it is due, without delaying the poll.
// The sampler's own due check and lease bound it to one sample per interval
// per identity per host, however many monitors poll.
const forkMonitorSample = Effect.fnUntraced(function* (
  scope: MonitorLoopScope,
  github: Context.Context<YeetGithubServices>
) {
  if (O.isNone(scope.sampler)) return;
  const { inFlight, sampler, scope: samplerScope } = scope.sampler.value;
  const busy = yield* Ref.modify(inFlight, (running) => [running, true] as const);
  if (busy) return;
  yield* sampler
    .sampleIfDue("monitor")
    .pipe(
      Effect.provideContext(github),
      Effect.timeoutOption(MONITOR_SAMPLE_TIMEOUT),
      Effect.ensuring(Ref.set(inFlight, false)),
      Effect.forkIn(samplerScope)
    );
});

interface MonitorWaveEscalation {
  readonly escalate: typeof escalateYeetPrWave;
  readonly escalated: Ref.Ref<HashSet.HashSet<string>>;
  readonly redSet: Ref.Ref<string>;
}

// The dead-owner escalation a loop runs (goals/yeet-pr-events W9): only a
// detached until-ready loop, the one process that knows no owner is attached,
// and by default only inside a detached job.
const monitorWaveEscalation = Effect.fn("YeetMonitorLoop.waveEscalation")(function* (
  options: YeetMonitorUntilMergedOptions
) {
  const detached = (options.attachment ?? YeetMonitorAttachment.Enum.detached) === YeetMonitorAttachment.Enum.detached;
  if (!detached || !yeetMonitorPolicyConverges(options.policy ?? YeetUntilMergedPolicy.make({}))) {
    return O.none<MonitorWaveEscalation>();
  }
  const { jobId } = yield* monitorJobAttribution();
  const escalate = O.orElse(O.fromUndefinedOr(options.escalateWave), () => O.as(jobId, escalateYeetPrWave));
  if (O.isNone(escalate)) return O.none<MonitorWaveEscalation>();
  return O.some<MonitorWaveEscalation>({
    escalate: escalate.value,
    escalated: yield* Ref.make(HashSet.empty<string>()),
    redSet: yield* Ref.make<string>(Str.empty),
  });
});

// After the inbox converges, a new wave on the pull request (the rows a job
// wait would return, less the ones this loop already escalated) goes to the
// escalation, which spawns the pr-wave notifier only when no owner session is
// live. Once the notifier was launched or had already been claimed, the rows
// and the red set are accounted for, so the same wave is not re-read as new; a
// rerun that comes back red is a new wave again. A live owner or a failed
// launch leaves the wave unaccounted, so the next poll re-probes it.
const escalateMonitorWave = Effect.fn("YeetMonitorLoop.escalateWave")(function* (
  context: RepoRunContext,
  observation: MonitorObservation,
  scope: MonitorLoopScope
) {
  if (O.isNone(scope.escalation)) return;
  const escalation = scope.escalation.value;
  const prNumber = O.fromUndefinedOr(observation.snapshot.remote.number);
  const headSha = observation.snapshot.remote.headSha;
  if (O.isNone(prNumber) || O.isNone(headSha)) return;
  const got = yield* Ref.get(escalation.escalated);
  const got5 = yield* Ref.get(escalation.redSet);
  const wave = yield* loadYeetPrWave(context.repoRoot, prNumber.value, got, O.some(got5));
  if (O.isNone(wave)) return;
  const escalated = yield* escalation.escalate(
    context.repoRoot,
    wave.value,
    headSha.value,
    O.fromUndefinedOr(observation.snapshot.remote.url)
  );
  // Only a launched or already claimed wave is settled. A live owner may die
  // before the rows are acked, and a failed launch released its claim, so
  // both are read again as new on the next poll.
  if (!(escalated.outcome === "spawned" || escalated.outcome === "already-escalated")) return;
  yield* Ref.update(escalation.escalated, (ids) =>
    HashSet.union(ids, HashSet.fromIterable(A.map(wave.value.entries, (entry) => entry.row.id)))
  );
  yield* O.match(wave.value.redSetKey, {
    onNone: () => Effect.void,
    onSome: (key) => Ref.set(escalation.redSet, key),
  });
});

// The loop's own scope holds forked samples, so they end with the loop.
const monitorSampler: Effect.Effect<O.Option<MonitorSampler>, never, Scope.Scope> = Effect.gen(function* () {
  const sampler = yield* Effect.serviceOption(GithubRateLimitSampler);
  if (O.isNone(sampler)) return O.none<MonitorSampler>();
  return O.some<MonitorSampler>({
    sampler: sampler.value,
    scope: yield* Effect.scope,
    inFlight: yield* Ref.make(false),
  });
});

const pollUntilMerged = Effect.fn("YeetMonitorLoop.poll")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  budget: YeetMonitorRerunBudget,
  previous: O.Option<MonitorHeadState>,
  firstCycle: boolean,
  scope: MonitorLoopScope
) {
  const collected = yield* collectMonitorStatus(context, options.collectStatus).pipe(Effect.result);
  if (Result.isFailure(collected)) {
    return MonitorPoll.make({ budget, head: previous, failure: O.some(collected.failure) });
  }
  // The rest of the poll reads GitHub as the loop's gh login. A login that does
  // not build fails this poll as a failed status read does, and the next poll
  // builds it again.
  const github = yield* Effect.result(scope.github);
  if (Result.isFailure(github)) {
    return MonitorPoll.make({ budget, head: previous, failure: O.some(github.failure) });
  }
  yield* forkMonitorSample(scope, github.success);
  return yield* Effect.provideContext(
    pollObservedHead(context, options, budget, previous, firstCycle, scope, collected.success),
    github.success
  );
});

// The first poll is the first time this session knows the pull request
// number, and the last moment before it starts reporting state the operator
// will act on, so under until-merged the comments they missed are printed
// here. Under until-ready the comment consumer turns them into inbox rows on
// every poll instead (convergeMonitorInbox), so there is nothing to replay.
// Whether this poll spent the one replay.
const replayFirstCycleComments = Effect.fn("YeetMonitorLoop.replayFirstCycleComments")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  snapshot: YeetStatusSnapshot,
  firstCycle: boolean
) {
  const prNumber = snapshot.remote.number;
  if (!firstCycle || prNumber === undefined) return false;
  if (!yeetMonitorPolicyConverges(options.policy ?? YeetUntilMergedPolicy.make({}))) {
    yield* (options.replayComments ?? replayYeetMonitorComments)(
      context,
      prNumber,
      YeetMonitorCommentConsumer.Enum["until-merged"]
    );
  }
  return true;
});

const pollObservedHead = Effect.fn("YeetMonitorLoop.pollObservedHead")(function* (
  context: RepoRunContext,
  options: YeetMonitorUntilMergedOptions,
  budget: YeetMonitorRerunBudget,
  previous: O.Option<MonitorHeadState>,
  firstCycle: boolean,
  scope: MonitorLoopScope,
  snapshot: YeetStatusSnapshot
) {
  const replayed = yield* replayFirstCycleComments(context, options, snapshot, firstCycle);
  const now = yield* options.now ?? DateTime.now;
  const observed = yield* observeMonitorHead(
    context,
    options,
    MonitorObservation.make({
      snapshot,
      poll: MonitorPoll.make({ budget, head: previous, replayed }),
      at: DateTime.formatIso(now),
      millis: DateTime.toEpochMillis(now),
    })
  );
  const converged = yield* convergeMonitorInbox(context, options, observed, scope.comments);
  yield* escalateMonitorWave(context, converged, scope);
  const settled = yield* settleAndCloseoutMonitorHead(context, options, converged);
  if (Result.isFailure(settled)) return settled.failure;
  const observation = settled.success;
  const detail = yield* reportMonitorObservation(observation);
  const terminal = yield* decideMonitorTerminal(context, options, observation, detail);
  if (O.isSome(terminal)) return terminal.value;
  const poll = yield* announceMonitorReadiness(context, options, observation);
  const triaged = yield* triageMonitorReds(context, options, MonitorObservation.make({ ...observation, poll }));
  return yield* returnOnMonitorWave(context, options, observation.snapshot, triaged, scope);
});

// A failed poll that hit a GitHub rate limit, with the `GET /rate_limit` read
// (none when it failed) that times its pause.
interface MonitorRateLimitHit {
  readonly limit: YeetGithubRateLimitKind;
  readonly snapshot: O.Option<YeetGithubRateLimitSnapshot>;
}

// Every failed poll reads `GET /rate_limit` (free on the primary limit): the
// status read drops gh's text at several sites, so an exhausted bucket is
// what proves a GraphQL-only drain whose failure reads as a census gap.
const monitorPollRateLimit = (
  options: YeetMonitorUntilMergedOptions,
  scope: MonitorLoopScope,
  next: MonitorPoll
): Effect.Effect<O.Option<MonitorRateLimitHit>> =>
  O.match(next.failure, {
    onNone: () => Effect.succeedNone,
    onSome: (failure) =>
      Effect.map(
        Effect.option(
          options.readRateLimit ??
            Effect.flatMap(scope.github, (github) => Effect.provideContext(readYeetGithubRateLimit, github))
        ),
        (snapshot) => O.map(resolveYeetGithubRateLimitKind(failure.message, snapshot), (limit) => ({ limit, snapshot }))
      ),
  });

// How a poll counts against the loop's budgets: a rate-limited failure is slept
// through rather than spending the poll-error budget.
const monitorPollOutcome = (next: MonitorPoll, rateLimit: O.Option<MonitorRateLimitHit>): YeetMonitorPollOutcome =>
  O.isSome(rateLimit)
    ? YeetMonitorPollOutcome.Enum["rate-limited"]
    : O.isSome(next.failure)
      ? YeetMonitorPollOutcome.Enum.failed
      : YeetMonitorPollOutcome.Enum.succeeded;

const reportMonitorPollFailure = (next: MonitorPoll, failures: number) =>
  Console.error(
    `[yeet] poll failed (${failures}/${YEET_MONITOR_POLL_ERROR_BUDGET}): ${O.match(next.failure, {
      onNone: () => Str.empty,
      onSome: (failure) => failure.message,
    })}`
  );

// A rate-limited poll sleeps until the exhausted bucket resets, or backs off
// exponentially when no bucket is empty or `GET /rate_limit` could not be read.
const pauseForMonitorRateLimit = Effect.fn("YeetMonitorLoop.pauseForRateLimit")(function* (
  options: YeetMonitorUntilMergedOptions,
  hit: MonitorRateLimitHit,
  budget: YeetMonitorPollBudget,
  interval: Duration.Duration
) {
  const now = yield* options.now ?? DateTime.now;
  const pause = decideYeetGithubRateLimitPause(
    YeetGithubRateLimitPauseInput.make({
      attempt: budget.rateLimited,
      interval,
      limit: hit.limit,
      now,
      snapshot: hit.snapshot,
    })
  );
  yield* Console.error(renderYeetGithubRateLimitPause(pause));
  return pause.sleep;
});

// Only the registration budget shortens a sleep: a registered check that is
// queued past the budget (ruling 49) keeps the normal interval, never a 0 ms spin.
const nextMonitorSleep = (next: MonitorPoll, interval: Duration.Duration): Duration.Duration => {
  if (O.isSome(next.failure)) return interval;
  // A held head has no budget to race: it sleeps the full interval and
  // re-reads the labels, since only the label can move it.
  const remaining = O.flatMap(next.head, (value) => value.verdict).pipe(
    O.filter((verdict) => !verdict.settled && verdict.budgetApplies),
    O.map((verdict) => Duration.millis(Math.max(0, verdict.timeoutMs - verdict.waitedMs)))
  );
  return O.match(remaining, { onNone: () => interval, onSome: Duration.min(interval) });
};

/**
 * Follow a pull request until its selected readiness or merge policy terminates.
 *
 * **When to use**
 *
 * Behind `yeet monitor --until-merged`, when the operator wants one session to
 * babysit the whole treadmill instead of re-arming a fresh monitor after every
 * push.
 *
 * **Details**
 *
 * Each poll re-reads `yeet status --remote`, so a push landing mid-session is
 * picked up without restarting: the new head SHA simply becomes the budget
 * scope for the next red wave. Settled heads receive a read-first closeout and
 * one durable readiness row. The policy selects whether readiness ends the
 * session; both policies bound unsettled waits and consecutive read errors.
 * Under `until-ready` the loop is also the inbox producer: every poll converges
 * the status snapshot into `check-failed`, `review-thread` and `base-drift`
 * rows, a base conflict writes one P0 `base-conflict` row per conflict on a
 * head (acked `cleared` by the loop if the same head turns mergeable again; a
 * conflict that returns on that head is the next generation's row), the first
 * poll of each head pins the wave record to it, every poll stamps the head's
 * required red set on the record, and a required red or a base conflict keeps
 * the loop polling instead of ending it. Inside a detached job that first poll
 * then binds the pull request to the job record, and `yeet job wait` hands the
 * wave back. An attached run (`attachment`) has no job, so it ends with `wave`
 * on the first new wake-set row on its pull request, or on a required red set
 * that names a red beyond the one the head was pinned with (a rerun that came
 * back red), printing the gate line with `waveRerunCommand`. Each poll also turns
 * new top-level comments from people other than the acting login, created
 * after `commentsSince` (the monitor job's submit time, or the loop's start),
 * into P1 `pr-comment` rows from the mode's own comment watermark, where
 * `until-merged` instead replays its first-cycle backlog to the log. Only an
 * already merged PR runs the supplied sweep.
 *
 * **Example** (Reference the merge loop)
 *
 * ```ts
 * import { runYeetMonitorUntilMerged } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(runYeetMonitorUntilMerged)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param context - Yeet run context for the branch being followed.
 * @param options - Loop policy, injectable read boundaries, sweep seam, and poll interval.
 * @returns The terminal state that ended the loop.
 * @category streams
 * @since 0.0.0
 */
export const runYeetMonitorUntilMerged: {
  (
    options: YeetMonitorUntilMergedOptions
  ): (
    context: RepoRunContext
  ) => Effect.Effect<
    YeetMonitorTerminalState,
    YeetCommandError,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >;
  (
    context: RepoRunContext,
    options: YeetMonitorUntilMergedOptions
  ): Effect.Effect<
    YeetMonitorTerminalState,
    YeetCommandError,
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Git
  >;
} = dual(
  2,
  Effect.fn("Yeet.runMonitorUntilMerged")(function* (
    context: RepoRunContext,
    options: YeetMonitorUntilMergedOptions
  ): Effect.fn.Return<
    YeetMonitorTerminalState,
    YeetCommandError,
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | ChildProcessSpawner.ChildProcessSpawner
    | Digest.Digest
    | Git
    | Scope.Scope
  > {
    const interval = O.getOrElse(O.fromNullishOr(options.pollInterval), () => mergeLoopPollInterval);
    let budget = emptyYeetMonitorRerunBudget;
    let head = O.none<MonitorHeadState>();
    let pollBudget = YeetMonitorPollBudget.make({});
    let firstCycle = true;
    const terminals = yeetMonitorLoopTerminals(
      options.policy ?? YeetUntilMergedPolicy.make({}),
      options.attachment ?? YeetMonitorAttachment.Enum.detached
    );
    // Wall-clock loop start, not `options.now`, so the window never spends a
    // tick of an injected poll clock.
    const argument1 = {
      since: options.commentsSince ?? (yield* Effect.map(DateTime.now, DateTime.formatIso)),
      actingLogin: yield* Ref.make(O.none<string>()),
    };
    const scope: MonitorLoopScope = {
      comments: argument1,
      // Read before the first poll converges anything, so every row this loop
      // writes, and every row another writer adds meanwhile, counts as new.
      waveBaseline: HashSet.has(terminals, YeetMonitorTerminalState.Enum.wave)
        ? yield* Effect.asSome(loadYeetInboxRowIds(context.repoRoot))
        : O.none(),
      escalation: yield* monitorWaveEscalation(options),
      github: yield* makeYeetGhLoginOnce(context.repoRoot),
      sampler: yield* monitorSampler,
    };
    while (true) {
      const next: MonitorPoll = yield* pollUntilMerged(context, options, budget, head, firstCycle, scope);
      firstCycle = firstCycle && !next.replayed;
      budget = next.budget;
      head = next.head;
      const rateLimit = yield* monitorPollRateLimit(options, scope, next);
      pollBudget = stepYeetMonitorPollBudget(pollBudget, monitorPollOutcome(next, rateLimit));
      const accounted = pollBudget;
      // A rate-limited poll past its own cap was demoted to an ordinary failure.
      const failed = () =>
        reportMonitorPollFailure(next, accounted.failures).pipe(
          Effect.as(
            accounted.failures === YEET_MONITOR_POLL_ERROR_BUDGET
              ? O.none<Duration.Duration>()
              : O.some(nextMonitorSleep(next, interval))
          )
        );
      const sleep = yield* O.match(rateLimit, {
        onNone: () =>
          accounted.outcome === YeetMonitorPollOutcome.Enum.failed
            ? failed()
            : Effect.succeedSome(nextMonitorSleep(next, interval)),
        onSome: (hit) =>
          accounted.outcome === YeetMonitorPollOutcome.Enum["rate-limited"]
            ? Effect.asSome(pauseForMonitorRateLimit(options, hit, accounted, interval))
            : failed(),
      });
      if (O.isNone(sleep)) return "poll-error-budget";
      if (accounted.outcome === YeetMonitorPollOutcome.Enum.succeeded && O.isSome(next.terminal)) {
        return next.terminal.value;
      }
      yield* Effect.sleep(sleep.value);
    }
  }, Effect.scoped)
);

const collectMonitorStatus = Effect.fn("YeetMonitorLoop.collectStatus")(function* (
  context: RepoRunContext,
  collectStatus: typeof collectYeetStatus = collectYeetStatus
) {
  const snapshot = yield* collectStatus(context, true);
  if (O.isSome(snapshot.remote.readFailure)) {
    return yield* snapshot.remote.readFailure.value;
  }
  return snapshot;
});
