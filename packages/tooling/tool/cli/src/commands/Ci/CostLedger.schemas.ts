/**
 * Schemas for the empty test legs of a check.yml run (`beep ci certainty`).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CiWorkflowJob } from "./LaneTimings.ts";

const $I = $RepoCliId.create("commands/Ci/CostLedger.schemas");

const NonNegativeInt = S.Int.check(S.isGreaterThanOrEqualTo(0));

/**
 * **Example** (Guard a planned lane)
 *
 * ```ts
 * import { CiLedgerPlannedLane } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiLedgerPlannedLane.is["test-unit"]("test-unit")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiLedgerPlannedLane = LiteralKit(["test-unit", "test-integration"]).pipe(
  $I.annoteSchema("CiLedgerPlannedLane", {
    description: "A lane whose partition jobs check.yml's Test Plan job allocates.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CiLedgerPlannedLane = typeof CiLedgerPlannedLane.Type;

/**
 * Whether a planned partition job had tasks to run.
 *
 * **Details**
 *
 * `selected`: the partition's own selection line counts tasks, or the plan
 * allocated it because its packages were selected. `empty`: its selection
 * line counts no task, or its lane's plan selected no task at all (an empty
 * leg). `undetermined`: neither source can say, which is the catch-all
 * partition the plan always allocates when its own line was not read.
 *
 * **Example** (Guard an empty leg)
 *
 * ```ts
 * import { CiLedgerLegTasks } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiLedgerLegTasks.is.empty("empty")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiLedgerLegTasks = LiteralKit(["selected", "empty", "undetermined"]).pipe(
  $I.annoteSchema("CiLedgerLegTasks", {
    description: "selected: the partition had tasks; empty: none (an empty leg); undetermined: no source can say.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CiLedgerLegTasks = typeof CiLedgerLegTasks.Type;

/**
 * One lane's line of a run's `Test Plan` output.
 *
 * **Details**
 *
 * `partitions` is the published plan (`test_unit: 3 of 24 partitions: …`).
 * `selectedTasks` and `laneTasks` come from the plan step's own line,
 * `[ci] test-integration plan: 1 partition(s) for 0 selected task(s) of 24`,
 * which only pull-request runs print; a push run plans every partition and
 * leaves both absent.
 *
 * **Example** (A plan that selected no integration task)
 *
 * ```ts
 * import { CiLedgerLanePlan } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const plan = CiLedgerLanePlan.make({
 *   lane: "test-integration",
 *   laneTasks: O.some(24),
 *   partitions: ["int-rest"],
 *   selectedTasks: O.some(0),
 * })
 * console.log(plan.partitions)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerLanePlan extends S.Opaque<CiLedgerLanePlan, { readonly brand: unique symbol }>()(
  S.Struct({
    lane: CiLedgerPlannedLane,
    laneTasks: NonNegativeInt.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    partitions: S.Array(S.NonEmptyString),
    selectedTasks: NonNegativeInt.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("CiLedgerLanePlan", {
      description: "One lane's published Test Plan partitions with the plan step's selected and lane task counts.",
    })
  )
) {}

/**
 * The `Test Plan` output of one run.
 *
 * **Example** (A plan for one lane)
 *
 * ```ts
 * import { CiLedgerLanePlan, CiLedgerTestPlan } from "@beep/repo-cli/commands/Ci"
 *
 * const plan = CiLedgerTestPlan.make({
 *   lanes: [CiLedgerLanePlan.make({ lane: "test-unit", partitions: ["unit-a"] })],
 * })
 * console.log(plan.lanes.length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerTestPlan extends S.Opaque<CiLedgerTestPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    lanes: S.Array(CiLedgerLanePlan),
  }).pipe(
    $I.annoteSchema("CiLedgerTestPlan", {
      description: "The Test Plan job's published partition plan, one entry per planned lane.",
    })
  )
) {}

/**
 * **Details**
 *
 * Every partition job prints a selection line,
 * `[ci] <lane> partition union proved: <n> executable tasks, <s> selected, <p> in <partition>.`,
 * and `partitionTasks` is its `<p>`, the tasks this partition runs.
 *
 * **Example** (An empty catch-all partition)
 *
 * ```ts
 * import { CiLedgerPartitionProof } from "@beep/repo-cli/commands/Ci"
 *
 * const proof = CiLedgerPartitionProof.make({
 *   lane: "test-integration",
 *   partition: "int-rest",
 *   partitionTasks: 0,
 *   selectedTasks: 0,
 * })
 * console.log(proof.partitionTasks)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerPartitionProof extends S.Opaque<CiLedgerPartitionProof, { readonly brand: unique symbol }>()(
  S.Struct({
    lane: CiLedgerPlannedLane,
    partition: S.NonEmptyString,
    partitionTasks: NonNegativeInt,
    selectedTasks: NonNegativeInt,
  }).pipe(
    $I.annoteSchema("CiLedgerPartitionProof", {
      description: "A partition job's own selection line: the lane's selected tasks and the tasks this partition runs.",
    })
  )
) {}

const ledgerPartitionProofsDefault: ReadonlyArray<CiLedgerPartitionProof> = [];

/**
 * The log-derived half of a {@link CiLedgerRun}: what is read from job logs
 * rather than from the jobs listing.
 *
 * **Details**
 *
 * `testPlan` is absent when the run's latest `Test Plan` log was not read or
 * printed no plan. `partitionProofs` holds the selection lines of the run's
 * catch-all partition jobs. The certainty corpus stores this beside each
 * check.yml run.
 *
 * **Example** (No log read)
 *
 * ```ts
 * import { CiLedgerRunLogs } from "@beep/repo-cli/commands/Ci"
 *
 * const logs = CiLedgerRunLogs.make({})
 * console.log(logs.partitionProofs.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerRunLogs extends S.Opaque<CiLedgerRunLogs, { readonly brand: unique symbol }>()(
  S.Struct({
    partitionProofs: S.Array(CiLedgerPartitionProof).pipe(
      S.withConstructorDefault(Effect.succeed(ledgerPartitionProofsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(ledgerPartitionProofsDefault))
    ),
    testPlan: CiLedgerTestPlan.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("CiLedgerRunLogs", {
      description: "A run's Test Plan output and catch-all partition selection lines, as read from job logs.",
    })
  )
) {}

/**
 * **Details**
 *
 * `testPlan` is absent when the run has no readable `Test Plan` job.
 * `partitionProofs` holds the selection lines read from the catch-all
 * partition's jobs, the one partition a plan allocates without a selected
 * task.
 *
 * **Example** (A run with no jobs read)
 *
 * ```ts
 * import { CiLedgerRun } from "@beep/repo-cli/commands/Ci"
 *
 * const run = CiLedgerRun.make({ jobs: [] })
 * console.log(run.partitionProofs.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerRun extends S.Opaque<CiLedgerRun, { readonly brand: unique symbol }>()(
  S.Struct({
    jobs: S.Array(CiWorkflowJob),
    partitionProofs: S.Array(CiLedgerPartitionProof).pipe(
      S.withConstructorDefault(Effect.succeed(ledgerPartitionProofsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(ledgerPartitionProofsDefault))
    ),
    testPlan: CiLedgerTestPlan.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("CiLedgerRun", {
      description: "One workflow run's per-attempt job union with its Test Plan output and partition selection lines.",
    })
  )
) {}

/**
 * **Details**
 *
 * An empty leg is a partition job of a planned lane that had no task to run.
 * `emptyLegMs` is absent while any leg of the run is undetermined.
 *
 * **Example** (Read a run's empty-leg time)
 *
 * ```ts
 * import type { CiLedgerRunRow } from "@beep/repo-cli/commands/Ci"
 *
 * const emptyLegMs = (row: CiLedgerRunRow) => row.emptyLegMs
 * console.log(typeof emptyLegMs)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiLedgerRunRow extends S.Opaque<CiLedgerRunRow, { readonly brand: unique symbol }>()(
  S.Struct({
    emptyLegMs: S.OptionFromNullOr(NonNegativeInt),
    emptyLegs: NonNegativeInt,
  }).pipe(
    $I.annoteSchema("CiLedgerRunRow", {
      description: "One run's empty test legs and their machine time.",
    })
  )
) {}
