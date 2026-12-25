/**
 * The empty test legs of a check.yml run, for `beep ci certainty`.
 *
 * **Details**
 *
 * The fold ({@link foldCiLedgerRun}) joins every Test Unit and Test
 * Integration partition job to the run's `Test Plan` output through the lane
 * map (`CiLaneJobs.ts`) and sums the time of the legs that had no task.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  CiSupportJobName,
  ciCallerJobName,
  ciJobPartition,
  ciJobShardFamily,
  ciLaneOfReportingName,
  ciLaneOfShardFamily,
  ciLaneShardJobName,
} from "./CiLaneJobs.ts";
import { CI_LANE_PARTITIONS } from "./CiLanePartitions.ts";
import {
  CiLedgerLanePlan,
  CiLedgerPartitionProof,
  CiLedgerPlannedLane,
  CiLedgerRunLogs,
  CiLedgerRunRow,
  CiLedgerTestPlan,
} from "./CostLedger.schemas.ts";
import { GITHUB_JOB_LOG_MAX_CHARS, readGithubJobLog } from "./JobLog.ts";
import type { CiLaneId } from "./CiLane.ts";
import type { CiLedgerLegTasks, CiLedgerRun } from "./CostLedger.schemas.ts";
import type { CiWorkflowJob } from "./LaneTimings.ts";

const $I = $RepoCliId.create("commands/Ci/CostLedger");

/**
 * The lane a hosted job belongs to, joined on the lane descriptor's
 * `contextName`.
 *
 * **Details**
 *
 * The names come from the lane map (`CiLaneJobs.ts`). A partition job
 * (`Lint (lint-a)`) joins through its context without the partition suffix;
 * a `Test Integration (<partition>)` job joins the `Heavy / Test Integration`
 * lane through its declared shard family. Earlier and conditional context
 * names (`Build`, `Coverage Artifact Migration`,
 * `Test Integration Partitions`) join their lane. Descriptors whose id is not
 * a {@link CiLaneId} (`pr-size`, `dependency-review`) never match, so
 * `Security` is the `security` lane. A job of a reusable workflow reports as
 * `<caller> / <job>`; when that whole name joins no lane, the job joins its
 * caller's lane, so a shard run through a called workflow
 * (`Test Unit (repo-cli-1) / Overflow`) stays on the shard's lane.
 *
 * **Example** (Join hosted job names to lanes)
 *
 * ```ts import.meta.vitest name="Join hosted job names to lanes"
 * import { jobNameToLane } from "@beep/repo-cli/commands/Ci/CostLedger"
 * import * as O from "effect/Option"
 *
 * O.getOrNull(jobNameToLane("Heavy / Check")) // => "check"
 * O.getOrNull(jobNameToLane("Lint (lint-a)")) // => "lint"
 * O.getOrNull(jobNameToLane("Test Integration (int-rest)")) // => "test-integration"
 * O.getOrNull(jobNameToLane("Test Unit (repo-cli-1) / Overflow")) // => "test-unit"
 * O.isNone(jobNameToLane("PR Size Label")) // => true
 * ```
 *
 * @param name - The hosted job name.
 * @returns The job's lane, or `None` for a job outside every lane.
 * @category utilities
 * @since 0.0.0
 */
export const jobNameToLane = (name: string): O.Option<CiLaneId> =>
  pipe(
    ciLaneOfReportingName(name),
    O.orElse(() => O.flatMap(ciJobShardFamily(name), ciLaneOfShardFamily)),
    O.orElse(() => O.flatMap(ciCallerJobName(name), jobNameToLane))
  );

const isPlannedLane = S.is(CiLedgerPlannedLane);

const CATCH_ALL_PARTITIONS: ReadonlyArray<readonly [CiLedgerPlannedLane, string]> = pipe(
  CI_LANE_PARTITIONS,
  A.filter((partition) => partition.lane === "test-integration" && partition.shard === undefined),
  A.map((partition) => ["test-integration", partition.id] as const)
);
const legKey = (lane: string, partition: string): string => `${lane}\u0000${partition}`;
const CATCH_ALL_KEYS = HashSet.fromIterable(A.map(CATCH_ALL_PARTITIONS, ([lane, id]) => legKey(lane, id)));

const PUBLISHED_PLAN = /(test_unit|test_integration): \d+ of \d+ partitions:(.*)$/;
const PLAN_STEP = /\[ci\] (test-unit|test-integration) plan: \d+ partition\(s\) for (\d+) selected task\(s\) of (\d+)/;
const PARTITION_PROOF =
  /\[ci\] (test-unit|test-integration) partition union proved: \d+ executable tasks, (\d+) selected, (\d+) in ([^ .]+)\./;

const CiLedgerPlanOutput = LiteralKit(["test_unit", "test_integration"]).pipe(
  $I.annoteSchema("CiLedgerPlanOutput", {
    description: "The Test Plan job output that publishes one planned lane's partitions.",
  })
);

const plannedLaneOfOutput = (output: typeof CiLedgerPlanOutput.Type): CiLedgerPlannedLane =>
  CiLedgerPlanOutput.match(output, {
    test_integration: (): CiLedgerPlannedLane => "test-integration",
    test_unit: (): CiLedgerPlannedLane => "test-unit",
  });

const TaskCount = S.NumberFromString.pipe(S.check(S.isInt(), S.isGreaterThanOrEqualTo(0)));

const decodePublishedPlan = S.decodeUnknownOption(S.Tuple([S.String, CiLedgerPlanOutput, S.String]));
const decodePlanStep = S.decodeUnknownOption(S.Tuple([S.String, CiLedgerPlannedLane, TaskCount, TaskCount]));
const decodePartitionProof = S.decodeUnknownOption(
  S.Tuple([S.String, CiLedgerPlannedLane, TaskCount, TaskCount, S.NonEmptyString])
);

const decodedLines = <A>(
  log: string,
  pattern: RegExp,
  decode: (groups: ReadonlyArray<string | undefined>) => O.Option<A>
): ReadonlyArray<A> =>
  A.getSomes(
    A.map(Str.split(log, "\n"), (line) =>
      O.flatMap(Str.match(pattern)(line), (groups) => decode(A.fromIterable(groups)))
    )
  );

const planStepCounts = (
  log: string,
  lane: CiLedgerPlannedLane
): { readonly laneTasks: O.Option<number>; readonly selectedTasks: O.Option<number> } =>
  O.match(
    A.findFirst(decodedLines(log, PLAN_STEP, decodePlanStep), ([, stepLane]) => stepLane === lane),
    {
      onNone: () => ({ laneTasks: O.none(), selectedTasks: O.none() }),
      onSome: ([, , selected, total]) => ({ laneTasks: O.some(total), selectedTasks: O.some(selected) }),
    }
  );

/**
 * Read a run's `Test Plan` job log into its published plan.
 *
 * **Details**
 *
 * Each lane's entry comes from the plan's published line; its task counts come
 * from the plan step's own line when the log has one (pull-request runs). The
 * GitHub log prefixes each line with a timestamp, so the lines are matched
 * anywhere on the line. A log with no published line is no plan.
 *
 * **Example** (Read a plan that selected no integration task)
 *
 * ```ts
 * import { parseCiLedgerTestPlan } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 *
 * const log = A.join(
 *   [
 *   "2026-11-14T14:32:20Z [ci] test-integration plan: 1 partition(s) for 0 selected task(s) of 24: int-rest",
 *   "2026-11-14T14:32:21Z test_integration: 1 of 20 partitions: int-rest",
 *   ],
 *   "\n"
 * )
 * const plan = O.getOrThrow(parseCiLedgerTestPlan(log))
 * console.log(plan.lanes[0]?.partitions) // ["int-rest"]
 * ```
 *
 * @param log - The Test Plan job's log text.
 * @returns The plan, or `None` when the log publishes none.
 * @category parsing
 * @since 0.0.0
 */
export const parseCiLedgerTestPlan = (log: string): O.Option<CiLedgerTestPlan> =>
  pipe(
    decodedLines(log, PUBLISHED_PLAN, decodePublishedPlan),
    A.map(([, output, partitions]) => {
      const lane = plannedLaneOfOutput(output);
      return CiLedgerLanePlan.make({
        ...planStepCounts(log, lane),
        lane,
        partitions: A.filter(Str.split(partitions, " "), Str.isNonEmpty),
      });
    }),
    O.liftPredicate(A.isReadonlyArrayNonEmpty),
    O.map((lanes) => CiLedgerTestPlan.make({ lanes }))
  );

/**
 * Read every partition selection line of a partition job's log.
 *
 * **Example** (Read an empty catch-all partition)
 *
 * ```ts
 * import { parseCiLedgerPartitionProofs } from "@beep/repo-cli/commands/Ci"
 *
 * const log = "[ci] test-integration partition union proved: 24 executable tasks, 0 selected, 0 in int-rest."
 * console.log(parseCiLedgerPartitionProofs(log)[0]?.partitionTasks) // 0
 * ```
 *
 * @param log - A partition job's log text.
 * @returns One proof per selection line, in log order.
 * @category parsing
 * @since 0.0.0
 */
export const parseCiLedgerPartitionProofs = (log: string): ReadonlyArray<CiLedgerPartitionProof> =>
  A.map(
    decodedLines(log, PARTITION_PROOF, decodePartitionProof),
    ([, lane, selectedTasks, partitionTasks, partition]) =>
      CiLedgerPartitionProof.make({ lane, partition, partitionTasks, selectedTasks })
  );

const instant = (value: string | null): O.Option<number> =>
  O.map(O.flatMap(O.fromNullOr(value), DateTime.make), DateTime.toEpochMillis);

// A skipped job lists a completion before its start, so it costs nothing.
const jobMs = (job: CiWorkflowJob): number =>
  O.getOrElse(
    O.map(O.all([instant(job.started_at), instant(job.completed_at)]), ([started, completed]) =>
      Num.max(0, completed - started)
    ),
    () => 0
  );

const isSkipped = (job: CiWorkflowJob): boolean => job.conclusion === "skipped";

const isRerunCopy = (jobs: ReadonlyArray<CiWorkflowJob>, job: CiWorkflowJob): boolean =>
  A.some(
    jobs,
    (earlier) =>
      earlier.run_attempt < job.run_attempt &&
      Str.Equivalence(earlier.name, job.name) &&
      earlier.started_at === job.started_at &&
      earlier.completed_at === job.completed_at
  );

const latestJobNamed = (jobs: ReadonlyArray<CiWorkflowJob>, name: string): O.Option<CiWorkflowJob> =>
  A.last(
    A.sort(
      A.filter(jobs, (job) => Str.Equivalence(job.name, name) && !isSkipped(job) && !isRerunCopy(jobs, job)),
      Order.mapInput(Order.Number, (job: CiWorkflowJob) => job.run_attempt)
    )
  );

const proofVerdict = (run: CiLedgerRun, lane: CiLedgerPlannedLane, partition: string): O.Option<CiLedgerLegTasks> =>
  O.map(
    A.findFirst(run.partitionProofs, (proof) => proof.lane === lane && Str.Equivalence(proof.partition, partition)),
    (proof): CiLedgerLegTasks => (proof.partitionTasks === 0 ? "empty" : "selected")
  );

const partitionsOfEarlierGroupedJob = (partition: string): ReadonlyArray<string> => Str.split(partition, "+");

// A plan allocates a sharded partition only for its selected packages, so it had tasks; a lane plan
// that selected none makes every leg it allocated empty; the catch-all partition is allocated either way.
const lanePlanVerdict = (plan: CiLedgerLanePlan, partition: string): O.Option<CiLedgerLegTasks> =>
  Match.value({
    catchAll: HashSet.has(CATCH_ALL_KEYS, legKey(plan.lane, partition)),
    noneSelected: O.exists(plan.selectedTasks, (count) => count === 0),
    planned: A.every(partitionsOfEarlierGroupedJob(partition), (member) => A.contains(plan.partitions, member)),
  }).pipe(
    Match.when({ noneSelected: true }, (): O.Option<CiLedgerLegTasks> => O.some("empty")),
    Match.when({ catchAll: false, planned: true }, (): O.Option<CiLedgerLegTasks> => O.some("selected")),
    Match.orElse(O.none<CiLedgerLegTasks>)
  );

const planVerdict = (run: CiLedgerRun, lane: CiLedgerPlannedLane, partition: string): O.Option<CiLedgerLegTasks> =>
  pipe(
    run.testPlan,
    O.flatMap((plan) => A.findFirst(plan.lanes, (entry) => entry.lane === lane)),
    O.flatMap((plan) => lanePlanVerdict(plan, partition))
  );

const legTasksOf = (run: CiLedgerRun, lane: CiLaneId, partition: O.Option<string>): O.Option<CiLedgerLegTasks> =>
  pipe(
    O.all({ lane: O.liftPredicate(lane, isPlannedLane), partition }),
    O.map(({ lane: planned, partition: id }) =>
      O.getOrElse(
        O.orElse(proofVerdict(run, planned, id), () => planVerdict(run, planned, id)),
        (): CiLedgerLegTasks => "undetermined"
      )
    )
  );

interface LaneJob {
  readonly lane: CiLaneId;
  readonly ms: number;
  readonly partition: O.Option<string>;
}

const laneJobsOf = (jobs: ReadonlyArray<CiWorkflowJob>): ReadonlyArray<LaneJob> =>
  A.getSomes(
    A.map(jobs, (job) =>
      O.map(jobNameToLane(job.name), (lane): LaneJob => ({ lane, ms: jobMs(job), partition: ciJobPartition(job.name) }))
    )
  );

interface Leg {
  readonly ms: number;
  readonly tasks: O.Option<CiLedgerLegTasks>;
}

const legsOf = (run: CiLedgerRun, laneJobs: ReadonlyArray<LaneJob>): ReadonlyArray<Leg> =>
  pipe(
    A.groupBy(laneJobs, (job) =>
      legKey(
        job.lane,
        O.getOrElse(job.partition, () => "")
      )
    ),
    R.values,
    A.map((group): Leg => {
      const { lane, partition } = A.headNonEmpty(group);
      return { ms: Num.sumAll(A.map(group, (job) => job.ms)), tasks: legTasksOf(run, lane, partition) };
    })
  );

const legsWithTasks = (legs: ReadonlyArray<Leg>, tasks: CiLedgerLegTasks): ReadonlyArray<Leg> =>
  A.filter(legs, (leg) => O.contains(leg.tasks, tasks));

const wrapperNames = (jobs: ReadonlyArray<CiWorkflowJob>): HashSet.HashSet<string> =>
  HashSet.fromIterable(A.getSomes(A.map(jobs, (job) => ciCallerJobName(job.name))));

const isWrapper =
  (callers: HashSet.HashSet<string>) =>
  (job: CiWorkflowJob): boolean =>
    A.isReadonlyArrayEmpty(job.labels) && HashSet.has(callers, job.name);

/**
 * Fold one run into its empty test legs.
 *
 * **Details**
 *
 * Rerun copies are dropped first (a later attempt's listing of a job with the
 * same name and timestamps as an earlier attempt's), then skipped jobs and
 * wrappers. A wrapper is a caller job with no runner whose called jobs
 * (`<caller> / <job>`) are listed: the called jobs carry the runner time.
 * Every other lane job joins the leg of its lane and partition. `emptyLegMs`
 * is absent while any leg is undetermined.
 *
 * **Example** (Fold a run with one empty partition)
 *
 * ```ts import.meta.vitest name="Fold a run with one empty partition"
 * import { foldCiLedgerRun } from "@beep/repo-cli/commands/Ci/CostLedger"
 * import { CiLedgerPartitionProof, CiLedgerRun } from "@beep/repo-cli/commands/Ci/CostLedger.schemas"
 * import { CiWorkflowJob } from "@beep/repo-cli/commands/Ci/LaneTimings"
 * import * as O from "effect/Option"
 *
 * const row = foldCiLedgerRun(
 *   CiLedgerRun.make({
 *     jobs: [
 *       CiWorkflowJob.make({
 *         completed_at: "2026-11-14T10:01:00Z",
 *         conclusion: "success",
 *         created_at: "2026-11-14T10:00:00Z",
 *         id: 1,
 *         labels: ["ubuntu-24.04"],
 *         name: "Test Integration (int-rest)",
 *         run_attempt: 1,
 *         run_id: 1,
 *         started_at: "2026-11-14T10:00:00Z",
 *         status: "completed",
 *       }),
 *     ],
 *     partitionProofs: [
 *       CiLedgerPartitionProof.make({
 *         lane: "test-integration",
 *         partition: "int-rest",
 *         partitionTasks: 0,
 *         selectedTasks: 0,
 *       }),
 *     ],
 *   })
 * )
 * row.emptyLegs // => 1
 * O.getOrNull(row.emptyLegMs) // => 60000
 * ```
 *
 * @param run - One run's jobs, Test Plan output and partition selection lines.
 * @returns The run's empty legs and their time.
 * @category use-cases
 * @since 0.0.0
 */
export const foldCiLedgerRun = (run: CiLedgerRun): CiLedgerRunRow => {
  const executed = A.filter(run.jobs, (job) => !isRerunCopy(run.jobs, job) && !isSkipped(job));
  const wrapper = isWrapper(wrapperNames(executed));
  const legs = legsOf(run, laneJobsOf(A.filter(executed, (job) => !wrapper(job))));
  const undetermined = legsWithTasks(legs, "undetermined");
  const empty = legsWithTasks(legs, "empty");
  return CiLedgerRunRow.make({
    emptyLegMs: O.as(O.liftPredicate(undetermined, A.isReadonlyArrayEmpty), Num.sumAll(A.map(empty, (leg) => leg.ms))),
    emptyLegs: empty.length,
  });
};

const readJobLog = Effect.fn("CiLedger.readJobLog")((job: CiWorkflowJob) =>
  readGithubJobLog(job.id, GITHUB_JOB_LOG_MAX_CHARS).pipe(Effect.option)
);

const readOptionalLog = (job: O.Option<CiWorkflowJob>) =>
  O.match(job, { onNone: () => Effect.succeedNone, onSome: readJobLog });

const testPlanJobOf = (jobs: ReadonlyArray<CiWorkflowJob>): O.Option<CiWorkflowJob> =>
  latestJobNamed(jobs, CiSupportJobName.Enum["Test Plan"]);

const catchAllJobsOf = (jobs: ReadonlyArray<CiWorkflowJob>): ReadonlyArray<O.Option<CiWorkflowJob>> =>
  A.map(CATCH_ALL_PARTITIONS, ([lane, partition]) => latestJobNamed(jobs, ciLaneShardJobName(partition, lane)));

/**
 * The number of job logs {@link readCiLedgerRunLogs} reads for a run's jobs.
 *
 * **Details**
 *
 * One for the latest `Test Plan` job and one for each latest catch-all
 * partition job the run has, so a caller that bounds its GitHub reads can
 * charge them before reading.
 *
 * **Example** (A run without a Test Plan job)
 *
 * ```ts
 * import { ciLedgerLogReads } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciLedgerLogReads([])) // 0
 * ```
 *
 * @param jobs - The run's per-attempt job union.
 * @returns How many job logs the read would request.
 * @category use-cases
 * @since 0.0.0
 */
export const ciLedgerLogReads = (jobs: ReadonlyArray<CiWorkflowJob>): number =>
  A.length(A.getSomes([testPlanJobOf(jobs), ...catchAllJobsOf(jobs)]));

/**
 * Read the logs a run's Test Plan join needs: its latest `Test Plan` job and
 * its latest catch-all partition jobs.
 *
 * **Details**
 *
 * A log that cannot be read leaves its part absent rather than failing, so the
 * fold leaves those legs undetermined.
 *
 * **Example** (Reference the reader)
 *
 * ```ts
 * import { readCiLedgerRunLogs } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof readCiLedgerRunLogs)
 * ```
 *
 * @param jobs - The run's per-attempt job union.
 * @returns The run's parsed Test Plan output and partition selection lines.
 * @category use-cases
 * @since 0.0.0
 */
export const readCiLedgerRunLogs = Effect.fn("CiLedger.readRunLogs")(function* (jobs: ReadonlyArray<CiWorkflowJob>) {
  const planLog = yield* readOptionalLog(testPlanJobOf(jobs));
  const catchAllLogs = yield* Effect.forEach(catchAllJobsOf(jobs), readOptionalLog, { concurrency: 1 });
  return CiLedgerRunLogs.make({
    partitionProofs: A.flatMap(A.getSomes(catchAllLogs), parseCiLedgerPartitionProofs),
    testPlan: O.flatMap(planLog, parseCiLedgerTestPlan),
  });
});
