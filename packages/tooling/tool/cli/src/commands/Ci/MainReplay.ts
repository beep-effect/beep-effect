/**
 * Merge-timestamp replay of one certainty corpus against the hosted job
 * ceiling, the heavy pool and the shared main concurrency group.
 *
 * **Details**
 *
 * {@link ciMainReplayWorkload} turns the corpus into run attempts: every
 * pull-request producer attempt as captured, and one push run per main
 * commit, arriving at its run's creation. A main run that reached a verdict on
 * its first attempt is a template; a commit replays its own run's jobs when
 * that run is a template, and otherwise (cancelled before running, re-run, or
 * no run) the nearest template of its docs class, or of any class. A commit
 * with no template is left out, and {@link buildCiMainReplayReport} refuses
 * such a window. Each job keeps its recorded pool and duration and
 * is released by the latest job of the same attempt that completed before it
 * was created, plus the recorded lag. {@link simulateCiMainReplay} drives the
 * attempts through first-come slots per pool; a heavy job holds its slot for
 * the VM boot before it starts. Main runs share one group: one runs, one
 * waits, and a newer arrival replaces the waiting one, which is then a
 * missing verdict. {@link buildCiMainReplayReport} fits the effective heavy
 * capacity and boot to the scorecard's numbers for the same corpus, states
 * the error, and projects each scenario at the fitted and the policy
 * capacity.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, O, Str } from "@beep/utils";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { dual, flow, identity, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as MutableHashMap from "effect/MutableHashMap";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import { CiCertaintyDistribution } from "./Certainty.schemas.ts";
import { buildCiCertaintyReport, ciCertaintyDistribution, ciCertaintyEpochMillis } from "./Certainty.ts";
import { CiCommandError } from "./Ci.errors.ts";
import { ciLaneShardJobName } from "./CiLaneJobs.ts";
import { CI_PUSH_LEG_SHARED_SETUP_SECONDS, CI_PUSH_LEGS } from "./CiPushLegs.ts";
import { CiRunnerClass, ciRunnerClassForLabels } from "./LaneTimings.ts";
import {
  CiMainReplayCalibration,
  CiMainReplayCalibrationError,
  CiMainReplayCapacity,
  CiMainReplayCapacityLabel,
  CiMainReplayJob,
  CiMainReplayMetrics,
  CiMainReplayObserved,
  CiMainReplayPool,
  CiMainReplayProjection,
  CiMainReplayReport,
  CiMainReplayRun,
  CiMainReplayRunOutcome,
  CiMainReplayScenarioId,
  CiMainReplayWorkload,
} from "./MainReplay.schemas.ts";
import type * as Digest from "effect/crypto/Digest";
import type { CiCertaintyCorpus, CiCertaintyReport, CiCertaintyRun } from "./Certainty.schemas.ts";
import type { CiPushLeg } from "./CiPushLegs.ts";
import type { CiWorkflowJob, CiWorkflowWindowRun } from "./LaneTimings.ts";
import type { CiMainReplayRequest } from "./MainReplay.schemas.ts";

const MINUTE_MILLIS = 60_000;
const HOUR_MILLIS = 3_600_000;
const DAY_MILLIS = 86_400_000;
const RELEASE_TOLERANCE_MILLIS = 2_000;
const OBSERVED_MIN_JOB_MILLIS = 1_000;
const HEAVY_ADMISSION_JOB = "Heavy Admission";
const PRODUCER_CHECK = "check.yml";
const VERDICT_CONCLUSIONS = HashSet.make("success", "failure");

/**
 * How many times the `redispatch` scenario re-runs one main commit that has
 * no verdict.
 *
 * **Example** (Print the ceiling)
 *
 * ```ts
 * import { CI_MAIN_REPLAY_REDISPATCH_ATTEMPTS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_MAIN_REPLAY_REDISPATCH_ATTEMPTS) // 2
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_MAIN_REPLAY_REDISPATCH_ATTEMPTS = 2;

/**
 * What the replay does not model.
 *
 * **Example** (Count the not-covered rows)
 *
 * ```ts
 * import { CI_MAIN_REPLAY_NOT_COVERED } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_MAIN_REPLAY_NOT_COVERED.length > 0)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_MAIN_REPLAY_NOT_COVERED: ReadonlyArray<string> = [
  "load outside the corpus (nightly, deploy, probe and other workflows) on the same pools",
  "the hosted concurrent-job ceiling as an admin read (the documented 60 is used; the corpus's peak is a sensitivity row)",
  "time-varying heavy capacity (cap bursts are folded into one fitted effective capacity)",
  "VM boot as an observed quantity (the jobs API starts a job's clock at pickup; boot is a fitted constant)",
  "dispatch order other than first come, first served within a pool",
  "duration changes under contention (every job replays its recorded wall time)",
  "main push re-run attempts after the first as they happened (the first push run of each commit is replayed; the redispatch scenario models re-runs it would make, not the week's own)",
  "the `queue: max` concurrency alternative",
];

const epochMillis = ciCertaintyEpochMillis;

const roundTo = (digits: number) => (value: number) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

const roundHundredths = roundTo(2);

const cancelledBeforePickup = (job: CiWorkflowJob): boolean =>
  job.conclusion === "cancelled" && !Str.isNonEmpty(job.runner_name ?? "");

const executedStart = (job: CiWorkflowJob): O.Option<number> =>
  job.conclusion === "skipped" || cancelledBeforePickup(job) ? O.none() : epochMillis(job.started_at);

const isExecuted = (job: CiWorkflowJob): boolean => O.isSome(executedStart(job));

const managedPool = (job: CiWorkflowJob): CiMainReplayPool =>
  A.some(job.labels, (label) => Str.includes("overflow")(Str.toLowerCase(label))) ? "overflow" : "heavy";

const poolOf = (job: CiWorkflowJob): CiMainReplayPool =>
  O.match(executedStart(job), {
    onNone: (): CiMainReplayPool => "none",
    onSome: (): CiMainReplayPool =>
      CiRunnerClass.match(ciRunnerClassForLabels(job.labels), {
        "github-hosted": (): CiMainReplayPool => "hosted",
        managed: () => managedPool(job),
        unknown: (): CiMainReplayPool => "none",
      }),
  });

const completionMillis = (job: CiWorkflowJob, captureMillis: number): number =>
  O.getOrElse(epochMillis(job.completed_at), () => captureMillis);

interface ReplayCandidate {
  readonly completed: O.Option<number>;
  readonly created: number;
  readonly index: number;
  readonly job: CiWorkflowJob;
}

interface ReplayPredecessor {
  readonly completed: number;
  readonly index: number;
}

const predecessorOf = (
  candidates: ReadonlyArray<ReplayCandidate>,
  self: ReplayCandidate
): O.Option<ReplayPredecessor> =>
  A.reduce(candidates, O.none<ReplayPredecessor>(), (best, candidate) =>
    O.match(candidate.completed, {
      onNone: () => best,
      onSome: (completed) =>
        candidate.created >= self.created ||
        completed > self.created + RELEASE_TOLERANCE_MILLIS ||
        O.exists(best, (present) => present.completed >= completed)
          ? best
          : O.some({ completed, index: candidate.index }),
    })
  );

/**
 * Reconstruct one run attempt's jobs as replay jobs.
 *
 * **Details**
 *
 * A job's predecessor is the job of the same attempt, created before it,
 * that completed last at or before its creation (two seconds of clock
 * tolerance). Without one it is a root job released by the attempt's
 * arrival. A job still running at capture time ends at capture.
 *
 * **Example** (A two-job chain)
 *
 * ```ts
 * import { ciMainReplayJobs, CiWorkflowJob } from "@beep/repo-cli/commands/Ci"
 *
 * const job = (id: number, created: string, started: string, completed: string) =>
 *   CiWorkflowJob.make({
 *     completed_at: completed,
 *     conclusion: "success",
 *     created_at: created,
 *     id,
 *     labels: ["ubuntu-24.04"],
 *     name: `job-${id}`,
 *     run_attempt: 1,
 *     run_id: 1,
 *     started_at: started,
 *     status: "completed",
 *   })
 * const jobs = ciMainReplayJobs(
 *   [job(1, "2026-11-22T00:00:00Z", "2026-11-22T00:00:05Z", "2026-11-22T00:01:00Z"), job(2, "2026-11-22T00:01:00Z", "2026-11-22T00:01:02Z", "2026-11-22T00:02:00Z")],
 *   Date.parse("2026-11-22T00:00:00Z"),
 *   Date.parse("2026-11-23T00:00:00Z")
 * )
 * console.log(jobs[1]?.predecessor) // Some(0)
 * ```
 *
 * @param jobs - The attempt's jobs as the jobs API returned them.
 * @param arrivalMillis - The attempt's arrival.
 * @param captureMillis - When the corpus was captured.
 * @returns One replay job per input job, in input order.
 * @category mapping
 * @since 0.0.0
 */
export const ciMainReplayJobs: {
  (
    arrivalMillis: number,
    captureMillis: number
  ): (jobs: ReadonlyArray<CiWorkflowJob>) => ReadonlyArray<CiMainReplayJob>;
  (jobs: ReadonlyArray<CiWorkflowJob>, arrivalMillis: number, captureMillis: number): ReadonlyArray<CiMainReplayJob>;
} = dual(
  3,
  (
    jobs: ReadonlyArray<CiWorkflowJob>,
    arrivalMillis: number,
    captureMillis: number
  ): ReadonlyArray<CiMainReplayJob> => {
    const candidates = A.map(
      jobs,
      (job, index): ReplayCandidate => ({
        completed: epochMillis(job.completed_at),
        created: O.getOrElse(epochMillis(job.created_at), () => arrivalMillis),
        index,
        job,
      })
    );
    return A.map(candidates, (self) => {
      const predecessor = predecessorOf(candidates, self);
      const start = executedStart(self.job);
      return CiMainReplayJob.make({
        durationMillis: O.match(start, {
          onNone: () => 0,
          onSome: (started) => Math.max(0, completionMillis(self.job, captureMillis) - started),
        }),
        lagMillis: Math.max(
          0,
          self.created - O.match(predecessor, { onNone: () => arrivalMillis, onSome: (present) => present.completed })
        ),
        name: self.job.name,
        pool: poolOf(self.job),
        predecessor: O.map(predecessor, (present) => present.index),
      });
    });
  }
);

const attemptsOf = (run: CiCertaintyRun): ReadonlyArray<readonly [number, ReadonlyArray<CiWorkflowJob>]> =>
  pipe(
    A.dedupeWith(
      A.map(run.jobs, (job) => job.run_attempt),
      (left, right) => left === right
    ),
    A.sort(Order.Number),
    A.map((attempt) => [attempt, A.filter(run.jobs, (job) => job.run_attempt === attempt)] as const)
  );

const pullRequestAttempts = (
  corpus: CiCertaintyCorpus,
  windowHeads: HashSet.HashSet<string>,
  codeHeads: HashSet.HashSet<string>,
  sinceMillis: number,
  untilMillis: number
): ReadonlyArray<CiMainReplayRun> => {
  const captureMillis = DateTime.toEpochMillis(corpus.capturedAt);
  return A.flatMap(corpus.pullRequestRuns, (run) =>
    A.map(attemptsOf(run), ([attempt, jobs]) => {
      const runCreatedMillis = DateTime.toEpochMillis(run.run.created_at);
      const arrivalMillis =
        attempt === 1
          ? runCreatedMillis
          : A.reduce(jobs, Number.POSITIVE_INFINITY, (earliest, job) =>
              Math.min(
                earliest,
                O.getOrElse(epochMillis(job.created_at), () => runCreatedMillis)
              )
            );
      return CiMainReplayRun.make({
        arrivalMillis,
        codeHead: HashSet.has(codeHeads, run.run.head_sha),
        docsOnly: !HashSet.has(codeHeads, run.run.head_sha),
        headSha: run.run.head_sha,
        inWindow: arrivalMillis >= sinceMillis && arrivalMillis < untilMillis,
        jobs: ciMainReplayJobs(jobs, arrivalMillis, captureMillis),
        kind: "pull-request",
        measured: attempt === 1 && HashSet.has(windowHeads, run.run.head_sha),
        producer: run.workflow,
      });
    })
  );
};

interface MainTemplate {
  readonly createdMillis: number;
  readonly docsOnly: boolean;
  readonly jobs: ReadonlyArray<CiMainReplayJob>;
  readonly runId: number;
}

const attemptOne = (jobs: ReadonlyArray<CiWorkflowJob>): ReadonlyArray<CiWorkflowJob> =>
  A.filter(jobs, (job) => job.run_attempt === 1);

const isVerdictRun = (run: CiWorkflowWindowRun): boolean =>
  O.exists(O.flatMap(run.conclusion, O.fromNullishOr), (conclusion) => HashSet.has(VERDICT_CONCLUSIONS, conclusion));

const mainTemplatesOf = (corpus: CiCertaintyCorpus): ReadonlyArray<MainTemplate> => {
  const captureMillis = DateTime.toEpochMillis(corpus.capturedAt);
  const docsBySha = HashMap.fromIterable(A.map(corpus.mainCommits, (commit) => [commit.sha, commit.docsOnly] as const));
  return pipe(
    corpus.mainRunJobs,
    A.filter(
      (read) => read.run.run_attempt === 1 && isVerdictRun(read.run) && A.some(attemptOne(read.jobs), isExecuted)
    ),
    A.map((read): MainTemplate => {
      const createdMillis = DateTime.toEpochMillis(read.run.created_at);
      return {
        createdMillis,
        docsOnly: O.getOrElse(HashMap.get(docsBySha, read.run.head_sha), () => false),
        jobs: ciMainReplayJobs(attemptOne(read.jobs), createdMillis, captureMillis),
        runId: read.run.id,
      };
    })
  );
};

const nearestTemplate = (
  templates: ReadonlyArray<MainTemplate>,
  createdMillis: number,
  docsOnly: boolean
): O.Option<MainTemplate> => {
  const byDistance = Order.mapInput(Order.Number, (template: MainTemplate) =>
    Math.abs(template.createdMillis - createdMillis)
  );
  const sameClass = A.filter(templates, (template) => template.docsOnly === docsOnly);
  const pool = A.isReadonlyArrayNonEmpty(sameClass) ? sameClass : templates;
  return A.match(pool, { onEmpty: O.none, onNonEmpty: (present) => O.some(A.min(present, byDistance)) });
};

const firstPushRun = (runs: ReadonlyArray<CiWorkflowWindowRun>): O.Option<CiWorkflowWindowRun> =>
  A.match(
    A.filter(runs, (run) => Str.equivalence(run.event, "push")),
    {
      onEmpty: O.none,
      onNonEmpty: (present) =>
        O.some(
          A.min(
            present,
            Order.mapInput(Order.Number, (run: CiWorkflowWindowRun) => DateTime.toEpochMillis(run.created_at))
          )
        ),
    }
  );

/**
 * Build the replay workload of one corpus window.
 *
 * **Details**
 *
 * Pull-request attempts enter the measured pickup and heavy-wait populations
 * when they are first attempts of a head the scorecard judged; main runs
 * never do. A main commit whose first push run reached a verdict on its first
 * attempt replays that attempt's jobs. A commit whose run was cancelled
 * before running, was re-run, or is missing replays the nearest such
 * template of its docs class, or of any class when its own class has none.
 * With no template at all the commit is left out, and
 * `buildCiMainReplayReport` refuses the corpus rather than count it.
 *
 * **Example** (An empty corpus)
 *
 * ```ts
 * import { buildCiCertaintyReport, CiCertaintyCorpus, ciMainReplayWorkload } from "@beep/repo-cli/commands/Ci"
 * import * as DateTime from "effect/DateTime"
 * import * as Effect from "effect/Effect"
 *
 * const corpus = CiCertaintyCorpus.make({
 *   capturedAt: DateTime.makeUnsafe("2026-11-23T00:00:00Z"),
 *   mainCommits: [],
 *   pullRequestRuns: [],
 *   requestCount: 0,
 *   requiredContexts: ["Lint"],
 *   since: DateTime.makeUnsafe("2026-11-22T00:00:00Z"),
 *   until: DateTime.makeUnsafe("2026-11-23T00:00:00Z"),
 * })
 * console.log(Effect.isEffect(Effect.map(buildCiCertaintyReport(corpus), (report) => ciMainReplayWorkload(corpus, report))))
 * ```
 *
 * @param corpus - The captured corpus.
 * @param report - The scorecard computed from the same corpus.
 * @returns The run attempts to replay.
 * @category constructors
 * @since 0.0.0
 */
export const ciMainReplayWorkload: {
  (report: CiCertaintyReport): (corpus: CiCertaintyCorpus) => CiMainReplayWorkload;
  (corpus: CiCertaintyCorpus, report: CiCertaintyReport): CiMainReplayWorkload;
} = dual(2, (corpus: CiCertaintyCorpus, report: CiCertaintyReport): CiMainReplayWorkload => {
  const sinceMillis = DateTime.toEpochMillis(corpus.since);
  const untilMillis = DateTime.toEpochMillis(corpus.until);
  const windowHeads = HashSet.fromIterable(A.map(report.heads, (head) => head.headSha));
  const codeHeads = HashSet.fromIterable(
    A.map(
      A.filter(report.heads, (head) => Str.equivalence(head.headClass, "code")),
      (head) => head.headSha
    )
  );
  const templates = mainTemplatesOf(corpus);
  const templateById = HashMap.fromIterable(A.map(templates, (template) => [template.runId, template] as const));
  const mainRuns = pipe(
    corpus.mainCommits,
    A.filter((commit) => {
      const committedMillis = DateTime.toEpochMillis(commit.committedAt);
      return committedMillis >= sinceMillis && committedMillis < untilMillis;
    }),
    A.flatMap((commit) => {
      const run = firstPushRun(commit.runs);
      const arrivalMillis = O.match(run, {
        onNone: () => DateTime.toEpochMillis(commit.committedAt),
        onSome: (present) => DateTime.toEpochMillis(present.created_at),
      });
      const own = O.flatMap(run, (present) => HashMap.get(templateById, present.id));
      const template = O.orElse(own, () => nearestTemplate(templates, arrivalMillis, commit.docsOnly));
      return A.fromOption(
        O.map(template, (present) =>
          CiMainReplayRun.make({
            arrivalMillis,
            codeHead: !commit.docsOnly,
            docsOnly: commit.docsOnly,
            headSha: commit.sha,
            inWindow: true,
            jobs: present.jobs,
            kind: "main",
            measured: false,
            producer: PRODUCER_CHECK,
          })
        )
      );
    })
  );
  return CiMainReplayWorkload.make({
    days: Math.max(untilMillis - sinceMillis, 1) / DAY_MILLIS,
    mainTemplates: A.length(templates),
    runs: A.appendAll(pullRequestAttempts(corpus, windowHeads, codeHeads, sinceMillis, untilMillis), mainRuns),
    sinceMillis,
    untilMillis,
  });
});

/**
 * Rewrite a workload under one scenario.
 *
 * **Example** (The current layout is the identity)
 *
 * ```ts
 * import { ciMainReplayScenario, CiMainReplayWorkload } from "@beep/repo-cli/commands/Ci"
 *
 * const workload = CiMainReplayWorkload.make({ days: 1, mainTemplates: 0, runs: [], sinceMillis: 0, untilMillis: 86_400_000 })
 * console.log(ciMainReplayScenario("current-layout")(workload) === workload) // true
 * ```
 *
 * @param scenario - The scenario to apply.
 * @returns The workload rewrite.
 * @category mapping
 * @since 0.0.0
 */
export const ciMainReplayScenario = (
  scenario: CiMainReplayScenarioId
): ((workload: CiMainReplayWorkload) => CiMainReplayWorkload) =>
  CiMainReplayScenarioId.match(scenario, {
    "current-layout": () => identity<CiMainReplayWorkload>,
    "throughput-layout": () => ciMainReplayPushLegs(CI_PUSH_LEGS, CI_PUSH_LEG_SHARED_SETUP_SECONDS * 1000),
    redispatch: () =>
      flow(
        ciMainReplayPushLegs(CI_PUSH_LEGS, CI_PUSH_LEG_SHARED_SETUP_SECONDS * 1000),
        (workload: CiMainReplayWorkload) =>
          CiMainReplayWorkload.make({ ...workload, mainRedispatchAttempts: CI_MAIN_REPLAY_REDISPATCH_ATTEMPTS })
      ),
  });

interface LegMerge {
  readonly absorbed: HashMap.HashMap<number, number>;
  readonly leaders: HashMap.HashMap<number, CiMainReplayJob>;
}

const legMergeOf = (
  jobs: ReadonlyArray<CiMainReplayJob>,
  leg: CiPushLeg,
  sharedSetupMillis: number
): O.Option<LegMerge> => {
  const names = HashSet.fromIterable(A.map(leg.partitions, (partition) => ciLaneShardJobName(partition, leg.lane)));
  const members = pipe(
    A.map(jobs, (job, index) => [job, index] as const),
    A.filter(([job]) => HashSet.has(names, job.name) && isPooled(job))
  );
  return pipe(
    A.head(members),
    O.filter(() => A.length(members) > 1),
    O.map(([leader, leaderIndex]): LegMerge => {
      const rest = A.drop(members, 1);
      const durations = A.map(members, ([job]) => job.durationMillis);
      const merged = CiMainReplayJob.make({
        ...leader,
        durationMillis: Math.max(
          Num.sumAll(durations) - A.length(rest) * sharedSetupMillis,
          A.reduce(durations, 0, Math.max)
        ),
        lagMillis: A.reduce(members, leader.lagMillis, (least, [job]) => Math.min(least, job.lagMillis)),
      });
      return {
        absorbed: HashMap.fromIterable(A.map(rest, ([, index]) => [index, leaderIndex] as const)),
        leaders: HashMap.make([leaderIndex, merged]),
      };
    })
  );
};

/**
 * Run the given push legs in every main run of a workload.
 *
 * **Details**
 *
 * In each main run, the executed shard jobs of one leg become one hosted job
 * at the position of its first member: its duration is the members' summed
 * wall time less `sharedSetupMillis` for every member after the first, and
 * never less than the longest member. The other members keep their slot in the
 * job list as pool `none` with no duration, and every job that was released by
 * one of them is released by the leg instead. Pull-request runs are unchanged.
 *
 * **Example** (Merge two shards of a main run)
 *
 * ```ts
 * import { CiMainReplayJob, CiMainReplayRun, CiMainReplayWorkload, CiPushLeg, ciMainReplayPushLegs } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const shard = (name: string) =>
 *   CiMainReplayJob.make({ durationMillis: 300_000, lagMillis: 0, name, pool: "hosted", predecessor: O.none() })
 * const run = CiMainReplayRun.make({
 *   arrivalMillis: 0,
 *   codeHead: true,
 *   docsOnly: false,
 *   headSha: "5e09d90a6da0000000000000000000000000000",
 *   inWindow: true,
 *   jobs: [shard("Test Unit (repo-cli-1)"), shard("Test Unit (repo-cli-6)")],
 *   kind: "main",
 *   measured: false,
 *   producer: "check.yml",
 * })
 * const leg = CiPushLeg.make({ id: "repo-cli-1+repo-cli-6", lane: "test-unit", partitions: ["repo-cli-1", "repo-cli-6"], projectedSeconds: 944 })
 * const workload = CiMainReplayWorkload.make({ days: 1, mainTemplates: 1, runs: [run], sinceMillis: 0, untilMillis: 86_400_000 })
 * const rewritten = ciMainReplayPushLegs([leg], 86_000)(workload)
 * console.log(rewritten.runs[0]?.jobs[0]?.durationMillis) // 514000
 * ```
 *
 * @param legs - The push legs to apply.
 * @param sharedSetupMillis - Setup each absorbed member no longer spends.
 * @returns The workload rewrite.
 * @category mapping
 * @since 0.0.0
 */
export const ciMainReplayPushLegs: {
  (legs: ReadonlyArray<CiPushLeg>, sharedSetupMillis: number): (workload: CiMainReplayWorkload) => CiMainReplayWorkload;
  (workload: CiMainReplayWorkload, legs: ReadonlyArray<CiPushLeg>, sharedSetupMillis: number): CiMainReplayWorkload;
} = dual(
  3,
  (workload: CiMainReplayWorkload, legs: ReadonlyArray<CiPushLeg>, sharedSetupMillis: number): CiMainReplayWorkload =>
    CiMainReplayWorkload.make({
      ...workload,
      runs: A.map(workload.runs, (run) => {
        if (!Str.equivalence(run.kind, "main")) {
          return run;
        }
        const merges = A.getSomes(A.map(legs, (leg) => legMergeOf(run.jobs, leg, sharedSetupMillis)));
        const absorbed = A.reduce(merges, HashMap.empty<number, number>(), (all, merge) =>
          HashMap.union(all, merge.absorbed)
        );
        const leaders = A.reduce(merges, HashMap.empty<number, CiMainReplayJob>(), (all, merge) =>
          HashMap.union(all, merge.leaders)
        );
        return CiMainReplayRun.make({
          ...run,
          jobs: A.map(run.jobs, (job, index) => {
            const released = CiMainReplayJob.make({
              ...job,
              predecessor: O.map(job.predecessor, (predecessor) =>
                O.getOrElse(HashMap.get(absorbed, predecessor), () => predecessor)
              ),
            });
            return O.match(HashMap.get(leaders, index), {
              onSome: identity,
              onNone: () =>
                HashMap.has(absorbed, index)
                  ? CiMainReplayJob.make({ ...job, durationMillis: 0, pool: "none" })
                  : released,
            });
          }),
        });
      }),
    })
);

type ActivePool = Exclude<CiMainReplayPool, "none">;

const activePool = (pool: CiMainReplayPool): O.Option<ActivePool> =>
  CiMainReplayPool.match(pool, {
    heavy: () => O.some<ActivePool>("heavy"),
    hosted: () => O.some<ActivePool>("hosted"),
    none: () => O.none<ActivePool>(),
    overflow: () => O.some<ActivePool>("overflow"),
  });

interface JobState {
  readonly children: Array<JobState>;
  readonly index: number;
  readonly job: CiMainReplayJob;
  readonly run: RunState;
}

interface RunState {
  admitted: boolean;
  arrived: boolean;
  readonly jobs: Array<JobState>;
  redispatches: number;
  remaining: number;
  readonly run: CiMainReplayRun;
  readonly starts: Array<O.Option<number>>;
}

interface Slot {
  readonly end: number;
  readonly job: JobState;
}

interface Release {
  readonly at: number;
  readonly job: JobState;
}

interface PoolState {
  readonly running: Array<Slot>;
  readonly slots: number;
  readonly waiting: Array<Release>;
}

interface Earliest<A> {
  readonly at: number;
  readonly index: number;
  readonly value: A;
}

const earliestOf = <A>(items: ReadonlyArray<A>, at: (item: A) => number): O.Option<Earliest<A>> =>
  A.reduce(items, O.none<Earliest<A>>(), (best, value, index) =>
    O.exists(best, (present) => present.at <= at(value)) ? best : O.some({ at: at(value), index, value })
  );

const ACTIVE_POOLS: ReadonlyArray<ActivePool> = ["hosted", "heavy", "overflow"];

const runStateOf = (run: CiMainReplayRun): RunState => {
  const state: RunState = {
    admitted: false,
    arrived: false,
    redispatches: 0,
    jobs: [],
    remaining: A.length(run.jobs),
    run,
    starts: A.map(run.jobs, () => O.none<number>()),
  };
  A.forEach(run.jobs, (job, index) => {
    state.jobs.push({ children: [], index, job, run: state });
  });
  A.forEach(state.jobs, (jobState) => {
    O.match(
      O.flatMap(jobState.job.predecessor, (predecessor) => O.fromUndefinedOr(state.jobs[predecessor])),
      {
        onNone: () => undefined,
        onSome: (parent) => {
          parent.children.push(jobState);
        },
      }
    );
  });
  return state;
};

/**
 * Drive a workload through the pools and the shared main group.
 *
 * **Details**
 *
 * Events are processed in time order: completions, then releases, then
 * arrivals at the same instant. A released job waits first come, first
 * served for a slot of its pool; a heavy job holds its slot for
 * `heavyBootMinutes` before it starts. A job of pool `none` completes when
 * released. A main run is admitted when no main run is running; otherwise it
 * waits, and a later main arrival replaces it. The model drains every
 * admitted run before it returns.
 *
 * **Example** (One main run at a time)
 *
 * ```ts
 * import { CiMainReplayCapacity, CiMainReplayJob, CiMainReplayRun, CiMainReplayWorkload, simulateCiMainReplay } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const main = (sha: string, arrivalMillis: number) =>
 *   CiMainReplayRun.make({
 *     arrivalMillis,
 *     codeHead: true,
 *     docsOnly: false,
 *     headSha: sha,
 *     inWindow: true,
 *     jobs: [CiMainReplayJob.make({ durationMillis: 600_000, lagMillis: 0, name: "Test", pool: "hosted", predecessor: O.none() })],
 *     kind: "main",
 *     measured: false,
 *     producer: "check.yml",
 *   })
 * const workload = CiMainReplayWorkload.make({
 *   days: 1,
 *   mainTemplates: 1,
 *   runs: [main("a", 0), main("b", 1_000), main("c", 2_000)],
 *   sinceMillis: 0,
 *   untilMillis: 86_400_000,
 * })
 * const capacity = CiMainReplayCapacity.make({ heavyBootMinutes: 0, heavySlots: 2, hostedSlots: 60, overflowSlots: 48 })
 * console.log(simulateCiMainReplay(workload, capacity).map((outcome) => outcome.admitted)) // [true, false, true]
 * ```
 *
 * @param workload - Run attempts to replay.
 * @param capacity - Slots per pool and the heavy VM boot.
 * @returns One outcome per run, in workload order.
 * @category use-cases
 * @since 0.0.0
 */
export const simulateCiMainReplay: {
  (capacity: CiMainReplayCapacity): (workload: CiMainReplayWorkload) => ReadonlyArray<CiMainReplayRunOutcome>;
  (workload: CiMainReplayWorkload, capacity: CiMainReplayCapacity): ReadonlyArray<CiMainReplayRunOutcome>;
} = dual(2, (workload: CiMainReplayWorkload, capacity: CiMainReplayCapacity): ReadonlyArray<CiMainReplayRunOutcome> => {
  const bootMillis = capacity.heavyBootMinutes * MINUTE_MILLIS;
  const pools: Record<ActivePool, PoolState> = {
    heavy: { running: [], slots: capacity.heavySlots, waiting: [] },
    hosted: { running: [], slots: capacity.hostedSlots, waiting: [] },
    overflow: { running: [], slots: capacity.overflowSlots, waiting: [] },
  };
  const states = A.map(workload.runs, runStateOf);
  const arrivals = A.sort(
    states,
    Order.mapInput(Order.Number, (state: RunState) => state.run.arrivalMillis)
  );
  const mainStates = A.filter(
    arrivals,
    (state) => Str.equivalence(state.run.kind, "main") && !state.run.docsOnly && state.run.inWindow
  );
  const releases: Array<Release> = [];
  let nextArrival = 0;
  let mainRunning: O.Option<RunState> = O.none();
  let mainWaiting: O.Option<RunState> = O.none();

  const redispatchCandidate = (): O.Option<RunState> =>
    pipe(
      mainStates,
      A.filter((state) => state.arrived && !state.admitted && state.redispatches < workload.mainRedispatchAttempts),
      A.last
    );

  const redispatch = (at: number): void => {
    if (at < workload.untilMillis && O.isNone(mainWaiting)) {
      O.match(redispatchCandidate(), {
        onNone: () => undefined,
        onSome: (state) => {
          state.redispatches += 1;
          if (O.isNone(mainRunning)) {
            mainRunning = O.some(state);
            admit(state, at);
          } else {
            mainWaiting = O.some(state);
          }
        },
      });
    }
  };

  const finishRun = (state: RunState, at: number): void => {
    if (O.exists(mainRunning, (current) => current === state)) {
      mainRunning = mainWaiting;
      mainWaiting = O.none();
      O.match(mainRunning, { onNone: () => undefined, onSome: (next) => admit(next, at) });
      redispatch(at);
    }
  };

  const admit = (state: RunState, at: number): void => {
    state.admitted = true;
    A.forEach(state.jobs, (jobState) => {
      if (O.isNone(jobState.job.predecessor)) {
        releases.push({ at: at + jobState.job.lagMillis, job: jobState });
      }
    });
    if (state.remaining === 0) {
      finishRun(state, at);
    }
  };

  const complete = (jobState: JobState, at: number): void => {
    A.forEach(jobState.children, (child) => {
      releases.push({ at: at + child.job.lagMillis, job: child });
    });
    jobState.run.remaining -= 1;
    if (jobState.run.remaining === 0) {
      finishRun(jobState.run, at);
    }
  };

  const dispatch = (poolName: ActivePool, now: number): void => {
    const pool = pools[poolName];
    const free = pool.slots - pool.running.length;
    if (free > 0) {
      A.forEach(pool.waiting.splice(0, free), (release) => {
        const start = now + (Str.equivalence(poolName, "heavy") ? bootMillis : 0);
        release.job.run.starts[release.job.index] = O.some(start);
        pool.running.push({ end: start + release.job.job.durationMillis, job: release.job });
      });
    }
  };

  const release = (due: Release): void =>
    O.match(activePool(due.job.job.pool), {
      onNone: () => {
        due.job.run.starts[due.job.index] = O.some(due.at);
        complete(due.job, due.at);
      },
      onSome: (poolName) => {
        pools[poolName].waiting.push(due);
        dispatch(poolName, due.at);
      },
    });

  const arrive = (state: RunState): void => {
    state.arrived = true;
    if (!Str.equivalence(state.run.kind, "main")) {
      admit(state, state.run.arrivalMillis);
    } else if (O.isNone(mainRunning)) {
      mainRunning = O.some(state);
      admit(state, state.run.arrivalMillis);
    } else {
      mainWaiting = O.some(state);
    }
  };

  const never = Number.POSITIVE_INFINITY;
  while (true) {
    const completion = A.reduce(ACTIVE_POOLS, O.none<Earliest<readonly [ActivePool, Slot]>>(), (best, poolName) =>
      O.match(
        earliestOf(pools[poolName].running, (slot) => slot.end),
        {
          onNone: () => best,
          onSome: (slot) =>
            O.exists(best, (present) => present.at <= slot.at)
              ? best
              : O.some({ at: slot.at, index: slot.index, value: [poolName, slot.value] as const }),
        }
      )
    );
    const due = earliestOf(releases, (entry) => entry.at);
    const arrival = O.fromUndefinedOr(arrivals[nextArrival]);
    const completionAt = O.match(completion, { onNone: () => never, onSome: (present) => present.at });
    const releaseAt = O.match(due, { onNone: () => never, onSome: (present) => present.at });
    const arrivalAt = O.match(arrival, { onNone: () => never, onSome: (state) => state.run.arrivalMillis });
    if (O.isSome(completion) && completionAt <= releaseAt && completionAt <= arrivalAt) {
      const [poolName, slot] = completion.value.value;
      pools[poolName].running.splice(completion.value.index, 1);
      complete(slot.job, slot.end);
      dispatch(poolName, slot.end);
    } else if (O.isSome(due) && releaseAt <= arrivalAt) {
      releases.splice(due.value.index, 1);
      release(due.value.value);
    } else if (O.isSome(arrival)) {
      nextArrival += 1;
      arrive(arrival.value);
    } else {
      break;
    }
  }

  return A.map(states, (state) =>
    CiMainReplayRunOutcome.make({
      admitted: state.admitted,
      redispatches: state.redispatches,
      run: state.run,
      starts: state.starts,
    })
  );
});

const minutesOf = (millis: number): number => Math.max(0, millis) / MINUTE_MILLIS;

const startedJobs = (outcome: CiMainReplayRunOutcome): ReadonlyArray<readonly [CiMainReplayJob, number]> =>
  A.getSomes(A.zipWith(outcome.run.jobs, outcome.starts, (job, start) => O.map(start, (at) => [job, at] as const)));

const firstStart = (outcome: CiMainReplayRunOutcome, keep: (job: CiMainReplayJob) => boolean): O.Option<number> =>
  A.match(
    A.filter(startedJobs(outcome), ([job]) => keep(job)),
    {
      onEmpty: O.none,
      onNonEmpty: (started) =>
        O.some(
          A.min(
            A.map(started, ([, at]) => at),
            Order.Number
          )
        ),
    }
  );

const isPooled = (job: CiMainReplayJob): boolean => !Str.equivalence(job.pool, "none");

const isManaged = (job: CiMainReplayJob): boolean =>
  Str.equivalence(job.pool, "heavy") || Str.equivalence(job.pool, "overflow");

const isHeavyAdmission = (job: CiMainReplayJob): boolean =>
  Str.equivalence(job.name, HEAVY_ADMISSION_JOB) && isPooled(job);

const heavyWaitOf = (outcome: CiMainReplayRunOutcome): O.Option<number> =>
  O.flatMap(firstStart(outcome, isHeavyAdmission), (start) =>
    O.map(
      firstStart(outcome, (job) => isManaged(job) && !Str.equivalence(job.name, HEAVY_ADMISSION_JOB)),
      (heavyStart) => minutesOf(heavyStart - start)
    )
  );

const hoursPerDay = (
  workload: CiMainReplayWorkload,
  outcomes: ReadonlyArray<CiMainReplayRunOutcome>,
  keep: (job: CiMainReplayJob) => boolean,
  extraMillisPerJob: number
): number =>
  roundTo(1)(
    A.reduce(outcomes, 0, (total, outcome) =>
      A.reduce(
        A.filter(
          startedJobs(outcome),
          ([job, start]) => keep(job) && start >= workload.sinceMillis && start < workload.untilMillis
        ),
        total,
        (sum, [job]) => sum + job.durationMillis + extraMillisPerJob
      )
    ) /
      HOUR_MILLIS /
      workload.days
  );

/**
 * Fold one simulation into the replay's numbers.
 *
 * **Details**
 *
 * First-wave pickup is a measured check.yml attempt's arrival to its first
 * job start on a runner; heavy wait is a measured attempt's Heavy
 * Admission start to its first managed job start, as the scorecard's
 * `admissionToHeavy` reads it. The verdict rate counts non-docs main runs the
 * group admitted.
 *
 * **Example** (An empty simulation)
 *
 * ```ts
 * import { ciMainReplayMetrics, CiMainReplayCapacity, CiMainReplayWorkload } from "@beep/repo-cli/commands/Ci"
 *
 * const workload = CiMainReplayWorkload.make({ days: 1, mainTemplates: 0, runs: [], sinceMillis: 0, untilMillis: 86_400_000 })
 * const capacity = CiMainReplayCapacity.make({ heavyBootMinutes: 0, heavySlots: 2, hostedSlots: 60, overflowSlots: 48 })
 * console.log(ciMainReplayMetrics(workload, capacity, []).mainCommits) // 0
 * ```
 *
 * @param workload - The replayed workload.
 * @param capacity - The capacity it ran at.
 * @param outcomes - The simulation's per-run outcomes.
 * @returns The replay's numbers.
 * @category mapping
 * @since 0.0.0
 */
export const ciMainReplayMetrics: {
  (
    capacity: CiMainReplayCapacity,
    outcomes: ReadonlyArray<CiMainReplayRunOutcome>
  ): (workload: CiMainReplayWorkload) => CiMainReplayMetrics;
  (
    workload: CiMainReplayWorkload,
    capacity: CiMainReplayCapacity,
    outcomes: ReadonlyArray<CiMainReplayRunOutcome>
  ): CiMainReplayMetrics;
} = dual(
  3,
  (
    workload: CiMainReplayWorkload,
    capacity: CiMainReplayCapacity,
    outcomes: ReadonlyArray<CiMainReplayRunOutcome>
  ): CiMainReplayMetrics => {
    const measured = A.filter(
      outcomes,
      (outcome) => outcome.run.measured && outcome.run.codeHead && Str.equivalence(outcome.run.kind, "pull-request")
    );
    const pickups = A.getSomes(
      A.map(
        A.filter(measured, (outcome) => Str.equivalence(outcome.run.producer, PRODUCER_CHECK)),
        (outcome) => O.map(firstStart(outcome, isPooled), (start) => minutesOf(start - outcome.run.arrivalMillis))
      )
    );
    const mains = A.filter(
      outcomes,
      (outcome) => Str.equivalence(outcome.run.kind, "main") && !outcome.run.docsOnly && outcome.run.inWindow
    );
    const verdicts = A.length(A.filter(mains, (outcome) => outcome.admitted));
    const isHeavy = (job: CiMainReplayJob) => Str.equivalence(job.pool, "heavy");
    return CiMainReplayMetrics.make({
      firstWavePickup: ciCertaintyDistribution(pickups),
      heavySlotHoursPerDay: hoursPerDay(workload, outcomes, isHeavy, 0),
      heavyHeldHoursPerDay: hoursPerDay(workload, outcomes, isHeavy, capacity.heavyBootMinutes * MINUTE_MILLIS),
      heavyWait: ciCertaintyDistribution(A.getSomes(A.map(measured, heavyWaitOf))),
      hostedJobHoursPerDay: hoursPerDay(workload, outcomes, (job) => Str.equivalence(job.pool, "hosted"), 0),
      mainCommits: A.length(mains),
      mainVerdictRate: A.isReadonlyArrayNonEmpty(mains) ? O.some(verdicts / A.length(mains)) : O.none(),
      mainVerdicts: verdicts,
    });
  }
);

/**
 * Heavy job-hours per day that a simulation's admitted in-window runs offer
 * the heavy pool.
 *
 * **Details**
 *
 * Every heavy job of a run the simulation admitted and whose arrival falls
 * inside the window counts with its recorded duration, whether it started
 * inside the window, after it, or not at all. This is the offered demand that
 * decision `cap-two-pair-reads-heavy-demand` reads at the diverging cap-2
 * pair, where started-job hours cannot see a job still queued at window end.
 * It is unrounded so that a paired comparison sees any added heavy work.
 *
 * **Example** (An empty simulation offers nothing)
 *
 * ```ts
 * import { ciMainReplayOfferedHeavyHoursPerDay, CiMainReplayWorkload } from "@beep/repo-cli/commands/Ci"
 *
 * const workload = CiMainReplayWorkload.make({ days: 1, mainTemplates: 0, runs: [], sinceMillis: 0, untilMillis: 86_400_000 })
 * console.log(ciMainReplayOfferedHeavyHoursPerDay(workload, [])) // 0
 * ```
 *
 * @param workload - The replayed workload.
 * @param outcomes - The simulation's per-run outcomes.
 * @returns Offered heavy job-hours per day.
 * @category mapping
 * @since 0.0.0
 */
export const ciMainReplayOfferedHeavyHoursPerDay: {
  (outcomes: ReadonlyArray<CiMainReplayRunOutcome>): (workload: CiMainReplayWorkload) => number;
  (workload: CiMainReplayWorkload, outcomes: ReadonlyArray<CiMainReplayRunOutcome>): number;
} = dual(
  2,
  (workload: CiMainReplayWorkload, outcomes: ReadonlyArray<CiMainReplayRunOutcome>): number =>
    A.reduce(
      A.filter(
        outcomes,
        (outcome) =>
          outcome.admitted &&
          outcome.run.arrivalMillis >= workload.sinceMillis &&
          outcome.run.arrivalMillis < workload.untilMillis
      ),
      0,
      (total, outcome) =>
        A.reduce(
          A.filter(outcome.run.jobs, (job) => Str.equivalence(job.pool, "heavy")),
          total,
          (sum, job) => sum + job.durationMillis
        )
    ) /
    HOUR_MILLIS /
    workload.days
);

const distinctCorpusJobs = (corpus: CiCertaintyCorpus): ReadonlyArray<CiWorkflowJob> =>
  pipe(
    [corpus.pullRequestRuns, corpus.mainRunJobs],
    A.flatMap((runs: ReadonlyArray<CiCertaintyRun>) => A.flatMap(runs, (run) => run.jobs)),
    A.map((job): readonly [number, CiWorkflowJob] => [job.id, job]),
    HashMap.fromIterable,
    HashMap.values,
    A.fromIterable
  );

const recordedHoursPerDay = (corpus: CiCertaintyCorpus, days: number, pool: CiMainReplayPool): number => {
  const sinceMillis = DateTime.toEpochMillis(corpus.since);
  const untilMillis = DateTime.toEpochMillis(corpus.until);
  const captureMillis = DateTime.toEpochMillis(corpus.capturedAt);
  const jobs = distinctCorpusJobs(corpus);
  const millis = A.reduce(jobs, 0, (total, job) => {
    const start = epochMillis(job.started_at);
    if (
      !Str.equivalence(poolOf(job), pool) ||
      O.isNone(start) ||
      start.value < sinceMillis ||
      start.value >= untilMillis
    ) {
      return total;
    }
    return total + Math.max(0, completionMillis(job, captureMillis) - start.value);
  });
  return roundTo(1)(millis / HOUR_MILLIS / days);
};

const measuredMetrics = (corpus: CiCertaintyCorpus, report: CiCertaintyReport, days: number): CiMainReplayMetrics => {
  const heavySlotHoursPerDay = recordedHoursPerDay(corpus, days, "heavy");
  return CiMainReplayMetrics.make({
    firstWavePickup: report.firstWavePickup,
    heavySlotHoursPerDay,
    heavyHeldHoursPerDay: heavySlotHoursPerDay,
    heavyWait: CiCertaintyDistribution.make({
      max: O.none(),
      mean: O.none(),
      n: report.admissionToHeavy.n,
      p50: report.admissionToHeavy.p50Minutes,
      p95: report.admissionToHeavy.p95Minutes,
    }),
    hostedJobHoursPerDay: recordedHoursPerDay(corpus, days, "hosted"),
    mainCommits: report.main.commits,
    mainVerdictRate: report.main.rate,
    mainVerdicts: report.main.verdicts,
  });
};

const difference = (simulated: O.Option<number>, measured: O.Option<number>): O.Option<number> =>
  O.zipWith(simulated, measured, (left, right) => roundTo(3)(left - right));

const relativeError = (simulated: O.Option<number>, measured: O.Option<number>): number =>
  O.getOrElse(
    O.zipWith(simulated, measured, (left, right) => Math.abs(left - right) / Math.max(Math.abs(right), 0.01)),
    () => 1
  );

const calibrationLoss = (simulated: CiMainReplayMetrics, measured: CiMainReplayMetrics): number =>
  relativeError(simulated.heavyWait.p50, measured.heavyWait.p50) +
  relativeError(simulated.heavyWait.p95, measured.heavyWait.p95) +
  relativeError(simulated.mainVerdictRate, measured.mainVerdictRate);

const replayAt = (workload: CiMainReplayWorkload, capacity: CiMainReplayCapacity): CiMainReplayMetrics =>
  ciMainReplayMetrics(workload, capacity, simulateCiMainReplay(workload, capacity));

/**
 * Fit the current-layout replay to the scorecard's measured week.
 *
 * **Details**
 *
 * Every pair of the request's heavy slot and VM boot candidates replays the
 * unchanged workload at the request's hosted ceiling and overflow cap. The
 * fit is the pair with the least summed relative error over heavy-wait p50,
 * heavy-wait p95 and the main verdict rate (the earliest pair on a tie);
 * first-wave pickup and heavy hours are reported, not fitted.
 *
 * **Example** (Reference the calibration)
 *
 * ```ts
 * import { calibrateCiMainReplay } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof calibrateCiMainReplay)
 * ```
 *
 * @param workload - The current-layout workload.
 * @param measured - The scorecard's numbers for the same corpus.
 * @param request - The calibration grid and fixed capacities.
 * @returns The fitted capacity, its numbers and its error.
 * @category use-cases
 * @since 0.0.0
 */
export const calibrateCiMainReplay: {
  (
    measured: CiMainReplayMetrics,
    request: CiMainReplayRequest
  ): (workload: CiMainReplayWorkload) => CiMainReplayCalibration;
  (
    workload: CiMainReplayWorkload,
    measured: CiMainReplayMetrics,
    request: CiMainReplayRequest
  ): CiMainReplayCalibration;
} = dual(
  3,
  (
    workload: CiMainReplayWorkload,
    measured: CiMainReplayMetrics,
    request: CiMainReplayRequest
  ): CiMainReplayCalibration => {
    const candidates = A.flatMap(request.heavySlotCandidates, (heavySlots) =>
      A.map(request.bootMinutes, (heavyBootMinutes) =>
        CiMainReplayCapacity.make({
          heavyBootMinutes,
          heavySlots,
          hostedSlots: request.hostedSlots,
          overflowSlots: request.overflowSlots,
        })
      )
    );
    const scored = A.map(candidates, (capacity) => {
      const simulated = replayAt(workload, capacity);
      return { capacity, loss: calibrationLoss(simulated, measured), simulated };
    });
    const fit = A.reduce(A.tailNonEmpty(scored), A.headNonEmpty(scored), (best, candidate) =>
      candidate.loss < best.loss ? candidate : best
    );
    return CiMainReplayCalibration.make({
      candidates: A.length(candidates),
      capacity: fit.capacity,
      error: CiMainReplayCalibrationError.make({
        firstWavePickupP95Minutes: difference(fit.simulated.firstWavePickup.p95, measured.firstWavePickup.p95),
        heavySlotHoursPerDay: roundTo(1)(fit.simulated.heavySlotHoursPerDay - measured.heavySlotHoursPerDay),
        heavyWaitP50Minutes: difference(fit.simulated.heavyWait.p50, measured.heavyWait.p50),
        heavyWaitP95Minutes: difference(fit.simulated.heavyWait.p95, measured.heavyWait.p95),
        mainVerdictRate: difference(fit.simulated.mainVerdictRate, measured.mainVerdictRate),
      }),
      loss: roundTo(3)(fit.loss),
      measured,
      simulated: fit.simulated,
    });
  }
);

const peakDistinctRunners = (corpus: CiCertaintyCorpus, pool: CiMainReplayPool): number => {
  const jobs = distinctCorpusJobs(corpus);
  const events = pipe(
    jobs,
    A.map((job) =>
      O.flatMap(
        O.zipWith(epochMillis(job.started_at), epochMillis(job.completed_at), (start, end) => [start, end] as const),
        ([start, end]): O.Option<ReadonlyArray<readonly [number, number, string]>> => {
          const runner = job.runner_name ?? `job-${job.id}`;
          return Str.equivalence(poolOf(job), pool) && end - start > OBSERVED_MIN_JOB_MILLIS
            ? O.some([
                [start, 1, runner],
                [end, -1, runner],
              ])
            : O.none();
        }
      )
    ),
    A.getSomes,
    A.flatten,
    A.sort(
      Order.combine(
        Order.mapInput(Order.Number, (event: readonly [number, number, string]) => event[0]),
        Order.mapInput(Order.Number, (event: readonly [number, number, string]) => event[1])
      )
    )
  );
  const active = MutableHashMap.empty<string, number>();
  return A.reduce(events, 0, (peak, [, delta, runner]) => {
    const count = O.getOrElse(MutableHashMap.get(active, runner), () => 0) + delta;
    if (count <= 0) {
      MutableHashMap.remove(active, runner);
    } else {
      MutableHashMap.set(active, runner, count);
    }
    return Math.max(peak, MutableHashMap.size(active));
  });
};

const capacityFor = (
  label: CiMainReplayCapacityLabel,
  calibration: CiMainReplayCalibration,
  request: CiMainReplayRequest,
  observed: CiMainReplayObserved
): CiMainReplayCapacity =>
  CiMainReplayCapacityLabel.match(label, {
    calibrated: () => calibration.capacity,
    "hosted-observed-peak": () =>
      CiMainReplayCapacity.make({
        ...calibration.capacity,
        hostedSlots: Math.max(observed.hostedPeakRunners, 1),
      }),
    policy: () =>
      CiMainReplayCapacity.make({
        ...calibration.capacity,
        heavySlots: request.policyHeavySlots,
        hostedSlots: request.hostedSlots,
      }),
  });

/**
 * Replay a corpus: calibrate the current layout against the scorecard's
 * measured week, then project every scenario at every capacity.
 *
 * **Example** (Reference the report builder)
 *
 * ```ts
 * import { buildCiMainReplayReport } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof buildCiMainReplayReport)
 * ```
 *
 * @param corpus - A certainty corpus captured by `beep ci certainty --write-corpus`.
 * @param request - The calibration grid and fixed capacities.
 * @returns The calibration, its error and every projection, with no per-run rows.
 * @category constructors
 * @since 0.0.0
 */
export const buildCiMainReplayReport = Effect.fn("Ci.buildCiMainReplayReport")(function* (
  corpus: CiCertaintyCorpus,
  request: CiMainReplayRequest
): Effect.fn.Return<CiMainReplayReport, CiCommandError, Digest.Digest> {
  const scorecard = yield* buildCiCertaintyReport(corpus);
  const workload = ciMainReplayWorkload(corpus, scorecard);
  const mainCommitsInWindow = A.some(corpus.mainCommits, (commit) => {
    const committedMillis = DateTime.toEpochMillis(commit.committedAt);
    return committedMillis >= workload.sinceMillis && committedMillis < workload.untilMillis;
  });
  if (workload.mainTemplates === 0 && mainCommitsInWindow) {
    return yield* CiCommandError.make({
      message:
        "The window has main commits but no completed attempt-one main run to replay them with; capture a window that has one.",
    });
  }
  const calibration = calibrateCiMainReplay(workload, measuredMetrics(corpus, scorecard, workload.days), request);
  const observed = CiMainReplayObserved.make({
    heavyPeakRunners: peakDistinctRunners(corpus, "heavy"),
    hostedPeakRunners: peakDistinctRunners(corpus, "hosted"),
    jobs: A.reduce(workload.runs, 0, (total, run) => total + A.length(run.jobs)),
    mainCommits: A.length(A.filter(workload.runs, (run) => Str.equivalence(run.kind, "main"))),
    mainTemplates: workload.mainTemplates,
    pullRequestAttempts: A.length(A.filter(workload.runs, (run) => Str.equivalence(run.kind, "pull-request"))),
  });
  const projections = A.flatMap(CiMainReplayScenarioId.literals, (scenario) => {
    const rewritten = ciMainReplayScenario(scenario)(workload);
    return A.map(CiMainReplayCapacityLabel.literals, (capacityLabel) => {
      const capacity = capacityFor(capacityLabel, calibration, request, observed);
      const outcomes = simulateCiMainReplay(rewritten, capacity);
      return CiMainReplayProjection.make({
        capacity,
        capacityLabel,
        heavyOfferedHoursPerDay: ciMainReplayOfferedHeavyHoursPerDay(rewritten, outcomes),
        mainRedispatches: A.reduce(outcomes, 0, (total, outcome) => total + outcome.redispatches),
        metrics: ciMainReplayMetrics(rewritten, capacity, outcomes),
        scenario,
      });
    });
  });
  return CiMainReplayReport.make({
    calibration,
    capturedAt: corpus.capturedAt,
    days: workload.days,
    notCovered: CI_MAIN_REPLAY_NOT_COVERED,
    observed,
    projections,
    scorecardCertified: scorecard.certified,
    since: corpus.since,
    until: corpus.until,
  });
});

const optionMinutes = (value: O.Option<number>): string =>
  O.match(value, { onNone: () => "n/a", onSome: (minutes) => `${roundHundredths(minutes)} min` });

const optionShare = (value: O.Option<number>): string =>
  O.match(value, { onNone: () => "n/a", onSome: (share) => `${roundTo(1)(share * 100)}%` });

const signedMinutes = (value: O.Option<number>): string =>
  O.match(value, {
    onNone: () => "n/a",
    onSome: (minutes) => `${minutes >= 0 ? "+" : ""}${roundHundredths(minutes)} min`,
  });

const signedPoints = (value: O.Option<number>): string =>
  O.match(value, {
    onNone: () => "n/a",
    onSome: (share) => `${share >= 0 ? "+" : ""}${roundTo(1)(share * 100)} pts`,
  });

const capacityLine = (capacity: CiMainReplayCapacity): string =>
  `hosted ${capacity.hostedSlots}, heavy ${capacity.heavySlots}, overflow ${capacity.overflowSlots}, heavy VM boot ${capacity.heavyBootMinutes} min`;

const metricsRow = (label: string, metrics: CiMainReplayMetrics): string =>
  `| ${label} | ${optionMinutes(metrics.firstWavePickup.p95)} | ${optionMinutes(metrics.heavyWait.p50)} | ${optionMinutes(metrics.heavyWait.p95)} | ${optionShare(metrics.mainVerdictRate)} (${metrics.mainVerdicts} of ${metrics.mainCommits}) | ${metrics.heavySlotHoursPerDay} | ${metrics.heavyHeldHoursPerDay} | ${metrics.hostedJobHoursPerDay} |`;

const METRICS_HEADER = [
  "| Run | PR first-wave pickup p95 | Heavy wait p50 | Heavy wait p95 | Main verdict rate | Heavy slot-h/day | Heavy held h/day (with boot) | Hosted job-h/day |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
];

/**
 * Render a replay report as Markdown, calibration first.
 *
 * **Example** (Reference the renderer)
 *
 * ```ts
 * import { renderCiMainReplayMarkdown } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof renderCiMainReplayMarkdown)
 * ```
 *
 * @param report - The report `buildCiMainReplayReport` produced.
 * @returns Markdown with no per-run rows.
 * @category formatting
 * @since 0.0.0
 */
export const renderCiMainReplayMarkdown = (report: CiMainReplayReport): string => {
  const { calibration, observed } = report;
  return A.join(
    [
      "# Merge-timestamp replay",
      "",
      `Window ${DateTime.formatIso(report.since)} to ${DateTime.formatIso(report.until)} (${roundTo(2)(report.days)} days), captured ${DateTime.formatIso(report.capturedAt)}; scorecard certified: ${report.scorecardCertified ? "yes" : "no"}.`,
      "",
      `Workload: ${observed.pullRequestAttempts} pull-request attempts, ${observed.mainCommits} main commits (${observed.mainTemplates} completed main runs as templates), ${observed.jobs} jobs. Peak distinct concurrent runners: hosted ${observed.hostedPeakRunners}, heavy ${observed.heavyPeakRunners}.`,
      "",
      "## Calibration (current layout against the measured week)",
      "",
      `Fitted over ${calibration.candidates} candidates: ${capacityLine(calibration.capacity)}; loss ${calibration.loss}.`,
      "",
      ...METRICS_HEADER,
      metricsRow("measured (scorecard)", calibration.measured),
      metricsRow("simulated", calibration.simulated),
      "",
      `Calibration error (simulated minus measured): first-wave pickup p95 ${signedMinutes(calibration.error.firstWavePickupP95Minutes)}, heavy wait p50 ${signedMinutes(calibration.error.heavyWaitP50Minutes)}, heavy wait p95 ${signedMinutes(calibration.error.heavyWaitP95Minutes)}, main verdict rate ${signedPoints(calibration.error.mainVerdictRate)}, heavy slot-hours per day ${calibration.error.heavySlotHoursPerDay}.`,
      "",
      "## Projections",
      "",
      ...METRICS_HEADER,
      ...A.map(report.projections, (projection) =>
        metricsRow(
          `${projection.scenario} @ ${projection.capacityLabel} (${capacityLine(projection.capacity)})`,
          projection.metrics
        )
      ),
      "",
      "Offered heavy demand counts every heavy job of an admitted in-window run, started or still queued at window end.",
      "",
      "| Run | Main re-dispatches | Offered heavy job-h/day |",
      "| --- | --- | --- |",
      ...A.map(
        report.projections,
        (projection) =>
          `| ${projection.scenario} @ ${projection.capacityLabel} | ${projection.mainRedispatches} | ${roundHundredths(projection.heavyOfferedHoursPerDay)} |`
      ),
      "",
      "## Not covered",
      "",
      ...A.map(report.notCovered, (row) => `- ${row}`),
    ],
    "\n"
  );
};
