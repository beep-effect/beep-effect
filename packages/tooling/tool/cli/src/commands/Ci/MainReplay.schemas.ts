/**
 * Schemas for the merge-timestamp replay (`beep ci main-replay`).
 *
 * **Details**
 *
 * The replay turns one certainty corpus into a workload of run attempts, each
 * a list of jobs with a recorded runner pool, a recorded duration and the job
 * whose completion released it, and drives that workload through a
 * discrete-event model of the GitHub-hosted job ceiling, the heavy pool, the
 * shard overflow pool and the shared main concurrency group. A scenario
 * rewrites the workload before the model runs; the current layout leaves it
 * unchanged. The calibration replays the current layout against the
 * scorecard's own numbers for the same corpus and states its error before any
 * projection is read.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CiCertaintyDistribution } from "./Certainty.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/MainReplay.schemas");

const NonNegativeInt = S.Int.check(S.isGreaterThanOrEqualTo(0));
const NonNegativeFinite = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const Share = S.Finite.check(S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(1));

/**
 * Runner pool a replayed job occupies.
 *
 * **Details**
 *
 * `hosted` is the GitHub-hosted pool under the concurrent-job ceiling,
 * `heavy` the managed heavy pool, `overflow` the managed shard overflow pool.
 * `none` is a job that never held a runner (skipped, cancelled before
 * pickup or of unknown pool): it completes the moment it is released.
 *
 * **Example** (List the pools)
 *
 * ```ts
 * import { CiMainReplayPool } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiMainReplayPool.literals)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiMainReplayPool = LiteralKit(["hosted", "heavy", "overflow", "none"]).pipe(
  $I.annoteSchema("CiMainReplayPool", {
    description: "Runner pool a replayed job occupies, or none when it never held a runner.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type CiMainReplayPool = typeof CiMainReplayPool.Type;

/**
 * Event class of a replayed run attempt.
 *
 * **Example** (List the run kinds)
 *
 * ```ts
 * import { CiMainReplayRunKind } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiMainReplayRunKind.literals)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiMainReplayRunKind = LiteralKit(["pull-request", "main"]).pipe(
  $I.annoteSchema("CiMainReplayRunKind", {
    description: "Whether a replayed run attempt is a pull-request producer run or a main push run.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type CiMainReplayRunKind = typeof CiMainReplayRunKind.Type;

/**
 * Workload rewrite a projection runs under.
 *
 * **Details**
 *
 * `current-layout` replays every run as captured. `throughput-layout` runs
 * main push runs as the slice-3 push legs. `redispatch` is the throughput
 * layout plus slice 4: whenever a main run finishes inside the window and the
 * group then has no waiting run, the newest non-docs main commit still
 * without a verdict is re-run into the free place, at most
 * `mainRedispatchAttempts` times per commit.
 *
 * **Example** (List the scenarios)
 *
 * ```ts
 * import { CiMainReplayScenarioId } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiMainReplayScenarioId.literals)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiMainReplayScenarioId = LiteralKit(["current-layout", "throughput-layout", "redispatch"]).pipe(
  $I.annoteSchema("CiMainReplayScenarioId", {
    description: "Workload rewrite a replay projection runs under.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type CiMainReplayScenarioId = typeof CiMainReplayScenarioId.Type;

/**
 * Which capacity a projection was run at.
 *
 * **Details**
 *
 * `calibrated` is the effective heavy capacity and VM boot the calibration
 * fitted to the measured week; `policy` is the documented hosted ceiling and
 * the heavy cap of `fleetPoolCapsProjection` with the fitted boot;
 * `hosted-observed-peak` is the calibrated capacity with the hosted ceiling
 * raised to the peak of distinct concurrent hosted runners the corpus shows.
 *
 * **Example** (List the capacity labels)
 *
 * ```ts
 * import { CiMainReplayCapacityLabel } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiMainReplayCapacityLabel.literals)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiMainReplayCapacityLabel = LiteralKit(["calibrated", "policy", "hosted-observed-peak"]).pipe(
  $I.annoteSchema("CiMainReplayCapacityLabel", {
    description: "Which capacity a replay projection was run at.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type CiMainReplayCapacityLabel = typeof CiMainReplayCapacityLabel.Type;

/**
 * **Example** (Describe a root job)
 *
 * ```ts
 * import { CiMainReplayJob } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const job = CiMainReplayJob.make({
 *   durationMillis: 60_000,
 *   lagMillis: 0,
 *   name: "Test Plan",
 *   pool: "hosted",
 *   predecessor: O.none(),
 * })
 * console.log(job.pool)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayJob extends S.Opaque<CiMainReplayJob, { readonly brand: unique symbol }>()(
  S.Struct({
    durationMillis: NonNegativeFinite,
    lagMillis: NonNegativeFinite,
    name: S.String,
    pool: CiMainReplayPool,
    predecessor: S.OptionFromNullOr(NonNegativeInt),
  }).pipe(
    $I.annoteSchema("CiMainReplayJob", {
      description:
        "One replayed job: its pool, recorded duration, and the index of the same attempt's job whose completion released it, with the release lag after it (or after the attempt's arrival).",
    })
  )
) {}

/**
 * **Example** (Describe an empty main run)
 *
 * ```ts
 * import { CiMainReplayRun } from "@beep/repo-cli/commands/Ci"
 *
 * const run = CiMainReplayRun.make({
 *   arrivalMillis: 0,
 *   codeHead: true,
 *   docsOnly: false,
 *   headSha: "5e09d90a6da0000000000000000000000000000",
 *   inWindow: true,
 *   jobs: [],
 *   kind: "main",
 *   measured: true,
 *   producer: "check.yml",
 * })
 * console.log(run.kind)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayRun extends S.Opaque<CiMainReplayRun, { readonly brand: unique symbol }>()(
  S.Struct({
    arrivalMillis: S.Finite,
    codeHead: S.Boolean,
    docsOnly: S.Boolean,
    headSha: S.NonEmptyString,
    inWindow: S.Boolean,
    jobs: S.Array(CiMainReplayJob),
    kind: CiMainReplayRunKind,
    measured: S.Boolean,
    producer: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("CiMainReplayRun", {
      description:
        "One replayed run attempt with its arrival, its jobs, and whether its pickup and heavy wait enter the measured populations.",
    })
  )
) {}

/**
 * **Example** (Describe an empty workload)
 *
 * ```ts
 * import { CiMainReplayWorkload } from "@beep/repo-cli/commands/Ci"
 *
 * const workload = CiMainReplayWorkload.make({ days: 1, mainTemplates: 0, runs: [], sinceMillis: 0, untilMillis: 86_400_000 })
 * console.log(workload.days)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayWorkload extends S.Opaque<CiMainReplayWorkload, { readonly brand: unique symbol }>()(
  S.Struct({
    days: S.Finite.check(S.isGreaterThan(0)),
    mainRedispatchAttempts: NonNegativeInt.pipe(S.withConstructorDefault(Effect.succeed(0))),
    mainTemplates: NonNegativeInt,
    runs: S.Array(CiMainReplayRun),
    sinceMillis: S.Finite,
    untilMillis: S.Finite,
  }).pipe(
    $I.annoteSchema("CiMainReplayWorkload", {
      description:
        "Replayed run attempts of one corpus window, with the window bounds, the number of completed main runs the main runs without their own jobs borrow from, and how many times one main commit without a verdict may be re-dispatched.",
    })
  )
) {}

/**
 * **Example** (Describe the policy capacity)
 *
 * ```ts
 * import { CiMainReplayCapacity } from "@beep/repo-cli/commands/Ci"
 *
 * const capacity = CiMainReplayCapacity.make({ heavyBootMinutes: 10, heavySlots: 2, hostedSlots: 60, overflowSlots: 48 })
 * console.log(capacity.heavySlots)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayCapacity extends S.Opaque<CiMainReplayCapacity, { readonly brand: unique symbol }>()(
  S.Struct({
    heavyBootMinutes: NonNegativeFinite,
    heavySlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    hostedSlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    overflowSlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
  }).pipe(
    $I.annoteSchema("CiMainReplayCapacity", {
      description:
        "Concurrent slots per runner pool and the minutes a heavy VM boots before its job starts, which hold the slot.",
    })
  )
) {}

/**
 * **Example** (Read a projection's verdict rate)
 *
 * ```ts
 * import type { CiMainReplayMetrics } from "@beep/repo-cli/commands/Ci"
 *
 * const rateOf = (metrics: CiMainReplayMetrics) => metrics.mainVerdictRate
 * console.log(typeof rateOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayMetrics extends S.Opaque<CiMainReplayMetrics, { readonly brand: unique symbol }>()(
  S.Struct({
    firstWavePickup: CiCertaintyDistribution,
    heavySlotHoursPerDay: NonNegativeFinite,
    heavyHeldHoursPerDay: NonNegativeFinite,
    heavyWait: CiCertaintyDistribution,
    hostedJobHoursPerDay: NonNegativeFinite,
    mainCommits: NonNegativeInt,
    mainVerdictRate: S.OptionFromNullOr(Share),
    mainVerdicts: NonNegativeInt,
  }).pipe(
    $I.annoteSchema("CiMainReplayMetrics", {
      description:
        "PR first-wave pickup and heavy wait in minutes, the main verdict rate over non-docs commits, and hosted and heavy hours per day of one replay.",
    })
  )
) {}

/**
 * Simulated minus measured for each calibrated number.
 *
 * **Example** (Read the heavy-wait error)
 *
 * ```ts
 * import type { CiMainReplayCalibrationError } from "@beep/repo-cli/commands/Ci"
 *
 * const errorOf = (error: CiMainReplayCalibrationError) => error.heavyWaitP95Minutes
 * console.log(typeof errorOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayCalibrationError extends S.Opaque<
  CiMainReplayCalibrationError,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    firstWavePickupP95Minutes: S.OptionFromNullOr(S.Finite),
    heavySlotHoursPerDay: S.Finite,
    heavyWaitP50Minutes: S.OptionFromNullOr(S.Finite),
    heavyWaitP95Minutes: S.OptionFromNullOr(S.Finite),
    mainVerdictRate: S.OptionFromNullOr(S.Finite),
  }).pipe(
    $I.annoteSchema("CiMainReplayCalibrationError", {
      description: "Simulated minus measured for each calibrated number; absent when either side is.",
    })
  )
) {}

/**
 * **Example** (Read the fitted capacity)
 *
 * ```ts
 * import type { CiMainReplayCalibration } from "@beep/repo-cli/commands/Ci"
 *
 * const fitted = (calibration: CiMainReplayCalibration) => calibration.capacity.heavySlots
 * console.log(typeof fitted)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayCalibration extends S.Opaque<CiMainReplayCalibration, { readonly brand: unique symbol }>()(
  S.Struct({
    candidates: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    capacity: CiMainReplayCapacity,
    error: CiMainReplayCalibrationError,
    loss: NonNegativeFinite,
    measured: CiMainReplayMetrics,
    simulated: CiMainReplayMetrics,
  }).pipe(
    $I.annoteSchema("CiMainReplayCalibration", {
      description:
        "The current-layout replay fitted to the scorecard's measured week: the grid size searched, the fitted capacity, the measured and simulated numbers, their error and the fit's loss.",
    })
  )
) {}

/**
 * **Example** (Read a projection's scenario)
 *
 * ```ts
 * import type { CiMainReplayProjection } from "@beep/repo-cli/commands/Ci"
 *
 * const scenarioOf = (projection: CiMainReplayProjection) => projection.scenario
 * console.log(typeof scenarioOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayProjection extends S.Opaque<CiMainReplayProjection, { readonly brand: unique symbol }>()(
  S.Struct({
    capacity: CiMainReplayCapacity,
    capacityLabel: CiMainReplayCapacityLabel,
    heavyOfferedHoursPerDay: NonNegativeFinite,
    mainRedispatches: NonNegativeInt,
    metrics: CiMainReplayMetrics,
    scenario: CiMainReplayScenarioId,
  }).pipe(
    $I.annoteSchema("CiMainReplayProjection", {
      description:
        "One scenario replayed at one capacity, with the heavy job-hours per day its admitted in-window runs offer the heavy pool, started or still queued, and the main re-dispatches it made.",
    })
  )
) {}

/**
 * **Example** (Read the observed hosted peak)
 *
 * ```ts
 * import type { CiMainReplayObserved } from "@beep/repo-cli/commands/Ci"
 *
 * const peakOf = (observed: CiMainReplayObserved) => observed.hostedPeakRunners
 * console.log(typeof peakOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayObserved extends S.Opaque<CiMainReplayObserved, { readonly brand: unique symbol }>()(
  S.Struct({
    heavyPeakRunners: NonNegativeInt,
    hostedPeakRunners: NonNegativeInt,
    jobs: NonNegativeInt,
    mainCommits: NonNegativeInt,
    mainTemplates: NonNegativeInt,
    pullRequestAttempts: NonNegativeInt,
  }).pipe(
    $I.annoteSchema("CiMainReplayObserved", {
      description: "Workload size and the peak distinct concurrent hosted and heavy runners the corpus's jobs show.",
    })
  )
) {}

/**
 * **Details**
 *
 * Read `calibration` first: a projection is only as good as the current
 * layout's fit to the measured week, and a difference between two
 * projections smaller than the calibration error is not a finding.
 *
 * **Example** (Read the policy projections)
 *
 * ```ts
 * import type { CiMainReplayReport } from "@beep/repo-cli/commands/Ci"
 *
 * const policy = (report: CiMainReplayReport) =>
 *   report.projections.filter((projection) => projection.capacityLabel === "policy")
 * console.log(typeof policy)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayReport extends S.Opaque<CiMainReplayReport, { readonly brand: unique symbol }>()(
  S.Struct({
    calibration: CiMainReplayCalibration,
    capturedAt: S.DateTimeUtcFromString,
    days: S.Finite.check(S.isGreaterThan(0)),
    notCovered: S.Array(S.NonEmptyString),
    observed: CiMainReplayObserved,
    projections: S.Array(CiMainReplayProjection),
    schemaVersion: S.tag("ci-main-replay-report/v1"),
    scorecardCertified: S.Boolean,
    since: S.DateTimeUtcFromString,
    until: S.DateTimeUtcFromString,
  }).pipe(
    $I.annoteSchema("CiMainReplayReport", {
      description:
        "Merge-timestamp replay of one certainty corpus: the calibration against the measured week, then each scenario projected at each capacity.",
    })
  )
) {}

/**
 * **Example** (Describe a one-point grid)
 *
 * ```ts
 * import { CiMainReplayRequest } from "@beep/repo-cli/commands/Ci"
 *
 * const request = CiMainReplayRequest.make({
 *   bootMinutes: [10],
 *   heavySlotCandidates: [12],
 *   hostedSlots: 60,
 *   overflowSlots: 48,
 *   policyHeavySlots: 2,
 * })
 * console.log(request.hostedSlots)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayRequest extends S.Opaque<CiMainReplayRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    bootMinutes: S.NonEmptyArray(NonNegativeFinite),
    heavySlotCandidates: S.NonEmptyArray(S.Int.check(S.isGreaterThanOrEqualTo(1))),
    hostedSlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    overflowSlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
    policyHeavySlots: S.Int.check(S.isGreaterThanOrEqualTo(1)),
  }).pipe(
    $I.annoteSchema("CiMainReplayRequest", {
      description:
        "The calibration grid (heavy slot and VM boot candidates) and the hosted ceiling, overflow cap and policy heavy cap the projections run at.",
    })
  )
) {}

/**
 * Per-run outcome of one simulation.
 *
 * **Details**
 *
 * `starts` holds each job's simulated start in epoch milliseconds (`None`
 * when it never started); `admitted` is false only for a main run replaced
 * while it waited in the shared group and never re-dispatched into a run;
 * `redispatches` counts the times the run was re-dispatched.
 *
 * **Example** (Read whether a run was admitted)
 *
 * ```ts
 * import type { CiMainReplayRunOutcome } from "@beep/repo-cli/commands/Ci"
 *
 * const admittedOf = (outcome: CiMainReplayRunOutcome) => outcome.admitted
 * console.log(typeof admittedOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiMainReplayRunOutcome extends S.Opaque<CiMainReplayRunOutcome, { readonly brand: unique symbol }>()(
  S.Struct({
    admitted: S.Boolean,
    redispatches: NonNegativeInt,
    run: CiMainReplayRun,
    starts: S.Finite.pipe(S.Option, S.Array),
  }).pipe(
    $I.annoteSchema("CiMainReplayRunOutcome", {
      description: "One replayed run's simulated job starts and whether the shared main group admitted it.",
    })
  )
) {}
