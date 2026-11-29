import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  buildCiCertaintyReport,
  buildCiMainReplayReport,
  CI_MAIN_REPLAY_HOSTED_CEILING,
  CI_MAIN_REPLAY_NOT_COVERED,
  CiCertaintyCorpus,
  CiCertaintyDistribution,
  CiCertaintyMainCommit,
  CiCertaintyRun,
  CiCommandError,
  CiMainReplayCalibration,
  CiMainReplayCalibrationError,
  CiMainReplayCapacity,
  CiMainReplayCorpusSource,
  CiMainReplayCorpusSourceLive,
  CiMainReplayJob,
  CiMainReplayMetrics,
  CiMainReplayObserved,
  CiMainReplayProjection,
  CiMainReplayReport,
  CiMainReplayRequest,
  CiMainReplayRun,
  CiMainReplayRunOutcome,
  CiMainReplayWorkload,
  CiWorkflowJob,
  CiWorkflowWindowRun,
  calibrateCiMainReplay,
  ciMainReplayCommand,
  ciMainReplayJobs,
  ciMainReplayMetrics,
  ciMainReplayOfferedHeavyHoursPerDay,
  ciMainReplayScenario,
  ciMainReplayWorkload,
  renderCiMainReplayMarkdown,
  simulateCiMainReplay,
} from "@beep/repo-cli/commands/Ci";
import { A, O, Str } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import * as NodeCrypto from "@effect/platform-node-shared/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import baselineCorpus from "./fixtures/ci-certainty/baseline-2026-11-09.json" with { type: "json" };

const MINUTE = 60_000;
const DAY = "2026-11-22";
const at = (time: string): string => `${DAY}T${time}Z`;
const millis = (time: string): number => DateTime.toEpochMillis(DateTime.makeUnsafe(at(time)));

interface WorkflowJobFields {
  readonly completed: string | null;
  readonly conclusion: string | null;
  readonly created: string;
  readonly labels: ReadonlyArray<string>;
  readonly name: string;
  readonly runAttempt: number;
  readonly runId: number;
  readonly runner: string | null;
  readonly started: string | null;
}

const stamp = (time: string | null): string | null => (P.isNull(time) ? null : at(time));

const workflowJob = (id: number, fields: Partial<WorkflowJobFields> & Pick<WorkflowJobFields, "created">) => {
  const job: WorkflowJobFields = {
    completed: null,
    conclusion: "success",
    labels: ["ubuntu-24.04"],
    name: `job-${id}`,
    runAttempt: 1,
    runId: 1,
    runner: `runner-${id}`,
    started: null,
    ...fields,
  };
  return CiWorkflowJob.make({
    completed_at: stamp(job.completed),
    conclusion: job.conclusion,
    created_at: at(job.created),
    id,
    labels: job.labels,
    name: job.name,
    run_attempt: job.runAttempt,
    run_id: job.runId,
    runner_name: job.runner,
    started_at: stamp(job.started),
    status: "completed",
  });
};

const sha = (seed: string): string => pipe(seed, Str.repeat(40), Str.slice(0, 40));

interface ReplayJobFields {
  readonly durationMinutes: number;
  readonly lagMinutes: number;
  readonly name: string;
  readonly pool: CiMainReplayJob["pool"];
  readonly predecessor: O.Option<number>;
}

const replayJob = (fields: Partial<ReplayJobFields>): CiMainReplayJob => {
  const job: ReplayJobFields = {
    durationMinutes: 10,
    lagMinutes: 0,
    name: "job",
    pool: "hosted",
    predecessor: O.none(),
    ...fields,
  };
  return CiMainReplayJob.make({
    durationMillis: job.durationMinutes * MINUTE,
    lagMillis: job.lagMinutes * MINUTE,
    name: job.name,
    pool: job.pool,
    predecessor: job.predecessor,
  });
};

interface ReplayRunFields {
  readonly arrivalMinutes: number;
  readonly docsOnly: boolean;
  readonly inWindow: boolean;
  readonly jobs: ReadonlyArray<CiMainReplayJob>;
  readonly kind: CiMainReplayRun["kind"];
  readonly measured: boolean;
  readonly producer: string;
  readonly sha: string;
}

const replayRun = (fields: Partial<ReplayRunFields>): CiMainReplayRun => {
  const run: ReplayRunFields = {
    arrivalMinutes: 0,
    docsOnly: false,
    inWindow: true,
    jobs: [replayJob({})],
    kind: "pull-request",
    measured: true,
    producer: "check.yml",
    sha: sha("a"),
    ...fields,
  };
  return CiMainReplayRun.make({
    arrivalMillis: run.arrivalMinutes * MINUTE,
    codeHead: !run.docsOnly,
    docsOnly: run.docsOnly,
    headSha: run.sha,
    inWindow: run.inWindow,
    jobs: run.jobs,
    kind: run.kind,
    measured: run.measured,
    producer: run.producer,
  });
};

const workloadOf = (runs: ReadonlyArray<CiMainReplayRun>): CiMainReplayWorkload =>
  CiMainReplayWorkload.make({ days: 1, mainTemplates: 0, runs, sinceMillis: 0, untilMillis: 86_400_000 });

const capacityOf = (fields: Partial<CiMainReplayCapacity>): CiMainReplayCapacity =>
  CiMainReplayCapacity.make({ heavyBootMinutes: 0, heavySlots: 2, hostedSlots: 60, overflowSlots: 48, ...fields });

const startMinutes = (start: O.Option<number> | undefined): O.Option<number> =>
  O.map(O.flatten(O.fromUndefinedOr(start)), (value) => value / MINUTE);

const windowRun = (
  id: number,
  fields: {
    readonly conclusion?: string;
    readonly created: string;
    readonly event: "pull_request" | "push";
    readonly runAttempt?: number;
    readonly sha: string;
  }
): CiWorkflowWindowRun =>
  CiWorkflowWindowRun.make({
    conclusion: O.fromUndefinedOr(fields.conclusion),
    created_at: DateTime.makeUnsafe(at(fields.created)),
    event: fields.event,
    head_sha: fields.sha,
    id,
    run_attempt: fields.runAttempt ?? 1,
  });

const syntheticCorpus = (): CiCertaintyCorpus => {
  const prRun = windowRun(100, { conclusion: "success", created: "01:00:00", event: "pull_request", sha: sha("b") });
  const prJobs = [
    workflowJob(1, { completed: "01:01:00", created: "01:00:00", name: "Test Plan", runId: 100, started: "01:00:05" }),
    workflowJob(2, {
      completed: "01:03:00",
      created: "01:01:00",
      name: "Heavy Admission",
      runId: 100,
      started: "01:01:10",
    }),
    workflowJob(3, {
      completed: "01:20:00",
      created: "01:03:00",
      labels: ["beep-fleet-heavy"],
      name: "Heavy / Check",
      runId: 100,
      runner: "beep-fleet-heavy-i-1",
      started: "01:10:00",
    }),
    workflowJob(4, {
      completed: "01:30:00",
      created: "01:20:00",
      name: "Test Plan",
      runAttempt: 2,
      runId: 100,
      started: "01:20:10",
    }),
  ];
  const mainOwn = windowRun(200, { conclusion: "success", created: "02:00:00", event: "push", sha: sha("c") });
  const mainCancelled = windowRun(201, { conclusion: "cancelled", created: "02:05:00", event: "push", sha: sha("d") });
  const mainJobs = [
    workflowJob(10, { completed: "02:10:00", created: "02:00:00", runId: 200, started: "02:00:05" }),
    workflowJob(11, {
      completed: "02:12:00",
      created: "02:10:00",
      labels: ["beep-fleet-overflow"],
      runId: 200,
      started: "02:10:30",
    }),
  ];
  return CiCertaintyCorpus.make({
    capturedAt: DateTime.makeUnsafe("2026-11-23T00:30:00Z"),
    mainCommits: [
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe(at("02:00:00")),
        docsOnly: false,
        runs: [mainOwn],
        sha: sha("c"),
      }),
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe(at("02:05:00")),
        docsOnly: false,
        runs: [mainCancelled],
        sha: sha("d"),
      }),
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe(at("02:06:00")),
        docsOnly: true,
        runs: [],
        sha: sha("e"),
      }),
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe("2026-11-21T12:00:00Z"),
        docsOnly: false,
        runs: [],
        sha: sha("f"),
      }),
    ],
    mainPushRuns: [mainOwn, mainCancelled],
    mainRunJobs: [
      CiCertaintyRun.make({ jobs: mainJobs, run: mainOwn, workflow: "check.yml" }),
      CiCertaintyRun.make({ jobs: [], run: mainCancelled, workflow: "check.yml" }),
    ],
    pullRequestRuns: [CiCertaintyRun.make({ jobs: prJobs, run: prRun, workflow: "check.yml" })],
    requestCount: 4,
    requiredContexts: ["Heavy / Check"],
    since: DateTime.makeUnsafe(at("00:00:00")),
    until: DateTime.makeUnsafe("2026-11-23T00:00:00Z"),
  });
};

const request = (fields: Partial<{ readonly boot: ReadonlyArray<number>; readonly slots: ReadonlyArray<number> }>) =>
  CiMainReplayRequest.make({
    bootMinutes: A.isReadonlyArrayNonEmpty(fields.boot ?? []) ? (fields.boot as A.NonEmptyReadonlyArray<number>) : [0],
    heavySlotCandidates: A.isReadonlyArrayNonEmpty(fields.slots ?? [])
      ? (fields.slots as A.NonEmptyReadonlyArray<number>)
      : [2],
    hostedSlots: 60,
    overflowSlots: 48,
    policyHeavySlots: 2,
  });

const decodeBaseline = S.decodeUnknownEffect(CiCertaintyCorpus);
const encodeCorpusJson = S.encodeEffect(S.fromJsonString(CiCertaintyCorpus));
const decodeReportJson = S.decodeUnknownEffect(S.fromJsonString(CiMainReplayReport));

const capacityJson = S.fromJsonString(CiMainReplayCapacity);

describe("CiMainReplayCapacity", () => {
  it.effect.prop(
    "encodes any capacity to JSON that decodes back to the same JSON",
    { capacity: Arbitrary.schema(CiMainReplayCapacity) },
    ({ capacity }) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(capacityJson)(capacity);
        const decoded = yield* S.decodeEffect(capacityJson)(encoded);
        const reencoded = yield* S.encodeEffect(capacityJson)(decoded);
        strictEqual(reencoded, encoded);
      })
  );
});

describe("ciMainReplayJobs", () => {
  it("chains a job to the latest job that completed before it was created", () => {
    const jobs = ciMainReplayJobs(
      [
        workflowJob(1, { completed: "00:01:00", created: "00:00:00", started: "00:00:05" }),
        workflowJob(2, { completed: "00:00:30", created: "00:00:00", started: "00:00:05" }),
        workflowJob(3, { completed: "00:05:00", created: "00:01:30", started: "00:01:40" }),
        workflowJob(4, { completed: "00:20:00", created: "00:00:10", started: "00:00:20" }),
      ],
      millis("00:00:00"),
      millis("01:00:00")
    );
    deepStrictEqual(
      A.map(jobs, (job) => job.predecessor),
      [O.none(), O.none(), O.some(0), O.none()]
    );
    deepStrictEqual(
      A.map(jobs, (job) => [job.lagMillis, job.durationMillis]),
      [
        [0, 55_000],
        [0, 25_000],
        [30_000, 200_000],
        [10_000, 1_180_000],
      ]
    );
  });

  it("classifies pools and zeroes jobs that never held a runner", () => {
    const pipeable = ciMainReplayJobs(millis("00:00:00"), millis("00:30:00"));
    const jobs = pipeable([
      workflowJob(1, { conclusion: "skipped", created: "00:00:00", started: "00:00:00", completed: "00:00:00" }),
      workflowJob(2, {
        conclusion: "cancelled",
        created: "00:00:00",
        runner: "",
        started: "00:00:01",
        completed: "00:01:00",
      }),
      workflowJob(3, {
        conclusion: "cancelled",
        created: "00:00:00",
        runner: null,
        started: "00:00:01",
        completed: "00:01:00",
      }),
      workflowJob(4, {
        conclusion: null,
        created: "00:00:00",
        labels: ["beep-fleet-heavy"],
        started: "00:10:00",
        completed: null,
      }),
      workflowJob(5, {
        created: "00:00:00",
        labels: ["beep-fleet-overflow"],
        started: "00:00:30",
        completed: "00:01:30",
      }),
      workflowJob(6, { created: "00:00:00", labels: [], started: "00:00:30", completed: "00:01:30" }),
      workflowJob(7, { created: "not-a-time", started: "00:00:30", completed: "00:01:30" }),
      workflowJob(8, { conclusion: "cancelled", created: "00:00:00", started: "00:00:02", completed: "00:02:00" }),
    ]);
    deepStrictEqual(
      A.map(jobs, (job) => job.pool),
      ["none", "none", "none", "heavy", "overflow", "none", "hosted", "hosted"]
    );
    deepStrictEqual(
      A.map(jobs, (job) => job.durationMillis),
      [0, 0, 0, 20 * MINUTE, MINUTE, MINUTE, MINUTE, 118_000]
    );
    strictEqual(jobs[6]?.lagMillis, 0);
  });
});

describe("simulateCiMainReplay", () => {
  it("keeps one main run waiting and replaces it with a newer arrival", () => {
    const main = (letter: string, arrivalMinutes: number) =>
      replayRun({ arrivalMinutes, kind: "main", measured: false, sha: sha(letter) });
    const outcomes = simulateCiMainReplay(workloadOf([main("a", 0), main("b", 1), main("c", 2)]), capacityOf({}));
    deepStrictEqual(
      A.map(outcomes, (outcome) => outcome.admitted),
      [true, false, true]
    );
    assertSome(startMinutes(outcomes[2]?.starts[0]), 10);
  });

  it("admits the waiting main run at once when the running one has no jobs", () => {
    const outcomes = simulateCiMainReplay(capacityOf({}))(
      workloadOf([
        replayRun({ arrivalMinutes: 0, jobs: [], kind: "main", measured: false }),
        replayRun({ arrivalMinutes: 0, kind: "main", measured: false }),
      ])
    );
    assertTrue(A.every(outcomes, (outcome) => outcome.admitted));
    assertSome(startMinutes(outcomes[1]?.starts[0]), 0);
  });

  it("queues jobs first come, first served and holds a heavy slot through the boot", () => {
    const outcomes = simulateCiMainReplay(
      workloadOf([
        replayRun({ arrivalMinutes: 0, jobs: [replayJob({ durationMinutes: 5 })] }),
        replayRun({ arrivalMinutes: 1, jobs: [replayJob({ durationMinutes: 5 })] }),
        replayRun({ arrivalMinutes: 0, jobs: [replayJob({ durationMinutes: 4, pool: "heavy" })] }),
        replayRun({
          arrivalMinutes: 0,
          jobs: [
            replayJob({ name: "gate", pool: "none" }),
            replayJob({ durationMinutes: 4, lagMinutes: 1, pool: "heavy", predecessor: O.some(0) }),
          ],
        }),
      ]),
      capacityOf({ heavyBootMinutes: 3, heavySlots: 1, hostedSlots: 1 })
    );
    assertSome(startMinutes(outcomes[0]?.starts[0]), 0);
    assertSome(startMinutes(outcomes[1]?.starts[0]), 5);
    assertSome(startMinutes(outcomes[2]?.starts[0]), 3);
    assertSome(startMinutes(outcomes[3]?.starts[0]), 0);
    assertSome(startMinutes(outcomes[3]?.starts[1]), 10);
  });
});

describe("simulateCiMainReplay with re-dispatch", () => {
  const main = (letter: string, arrivalMinutes: number, fields: Partial<ReplayRunFields> = {}) =>
    replayRun({ arrivalMinutes, kind: "main", measured: false, sha: sha(letter), ...fields });
  const redispatching = (runs: ReadonlyArray<CiMainReplayRun>, untilMinutes = 1_440) =>
    CiMainReplayWorkload.make({
      days: 1,
      mainRedispatchAttempts: 1,
      mainTemplates: 0,
      runs,
      sinceMillis: 0,
      untilMillis: untilMinutes * MINUTE,
    });

  it("re-runs the replaced commit into the free waiting place once the group has no waiting run", () => {
    const outcomes = simulateCiMainReplay(redispatching([main("a", 0), main("b", 1), main("c", 2)]), capacityOf({}));
    deepStrictEqual(
      A.map(outcomes, (outcome) => [outcome.admitted, outcome.redispatches] as const),
      [
        [true, 0],
        [true, 1],
        [true, 0],
      ]
    );
    assertSome(startMinutes(outcomes[2]?.starts[0]), 10);
    assertSome(startMinutes(outcomes[1]?.starts[0]), 20);
  });

  it("re-dispatches the newest unverdicted non-docs commit first and stops at the attempt ceiling", () => {
    const outcomes = simulateCiMainReplay(
      redispatching([
        main("a", 0),
        main("b", 1),
        main("c", 2),
        main("d", 3, { docsOnly: true }),
        main("e", 4),
        main("f", 15),
      ]),
      capacityOf({})
    );
    deepStrictEqual(
      A.map(outcomes, (outcome) => [outcome.admitted, outcome.redispatches] as const),
      [
        [true, 0],
        [true, 1],
        [false, 1],
        [false, 0],
        [true, 0],
        [true, 0],
      ]
    );
  });

  it("admits a re-dispatch at once when the group is idle and makes none after the window", () => {
    const inside = simulateCiMainReplay(
      redispatching([main("a", 0), main("b", 1), main("c", 2, { jobs: [] })]),
      capacityOf({})
    );
    deepStrictEqual(
      A.map(inside, (outcome) => [outcome.admitted, outcome.redispatches] as const),
      [
        [true, 0],
        [true, 1],
        [true, 0],
      ]
    );
    assertSome(startMinutes(inside[1]?.starts[0]), 10);
    const late = simulateCiMainReplay(redispatching([main("a", 0), main("b", 1), main("c", 2)], 5), capacityOf({}));
    deepStrictEqual(
      A.map(late, (outcome) => outcome.redispatches),
      [0, 0, 0]
    );
  });

  it("offers the heavy pool the heavy jobs of every admitted in-window run, started or not", () => {
    const heavy = [replayJob({ durationMinutes: 30, pool: "heavy" })];
    const workload = redispatching([main("a", 0, { jobs: heavy }), main("b", 1, { jobs: heavy })]);
    const outcomes = simulateCiMainReplay(workload, capacityOf({}));
    strictEqual(ciMainReplayOfferedHeavyHoursPerDay(workload, outcomes), 1);
    strictEqual(ciMainReplayOfferedHeavyHoursPerDay(outcomes)(workload), 1);
    strictEqual(
      ciMainReplayOfferedHeavyHoursPerDay(workload, [
        CiMainReplayRunOutcome.make({
          admitted: false,
          redispatches: 0,
          run: main("c", 0, { jobs: heavy }),
          starts: [],
        }),
        CiMainReplayRunOutcome.make({
          admitted: true,
          redispatches: 0,
          run: main("d", -5, { jobs: heavy }),
          starts: [],
        }),
      ]),
      0
    );
  });
});

describe("ciMainReplayMetrics", () => {
  it("reads first-wave pickup, heavy wait and the verdict rate from the simulation", () => {
    const workload = workloadOf([
      replayRun({
        arrivalMinutes: 0,
        jobs: [
          replayJob({ durationMinutes: 1, name: "Heavy Admission" }),
          replayJob({
            durationMinutes: 6,
            lagMinutes: 0,
            name: "Heavy / Check",
            pool: "heavy",
            predecessor: O.some(0),
          }),
        ],
      }),
      replayRun({ arrivalMinutes: 0, jobs: [replayJob({ durationMinutes: 2 })], producer: "heavy-admit.yml" }),
      replayRun({ arrivalMinutes: 0, measured: false }),
      replayRun({ arrivalMinutes: 30, kind: "main", measured: false, sha: sha("m") }),
      replayRun({ arrivalMinutes: 31, docsOnly: true, kind: "main", measured: false, sha: sha("n") }),
      replayRun({ arrivalMinutes: 32, inWindow: false, kind: "main", measured: false, sha: sha("o") }),
    ]);
    const capacity = capacityOf({ heavyBootMinutes: 2 });
    const metrics = ciMainReplayMetrics(capacity, simulateCiMainReplay(workload, capacity))(workload);
    strictEqual(metrics.firstWavePickup.n, 1);
    assertSome(metrics.heavyWait.p50, 3);
    strictEqual(metrics.mainCommits, 1);
    strictEqual(metrics.mainVerdicts, 1);
    assertSome(metrics.mainVerdictRate, 1);
    strictEqual(metrics.heavySlotHoursPerDay, 0.1);
    strictEqual(metrics.heavyHeldHoursPerDay, 0.1);
    strictEqual(metrics.hostedJobHoursPerDay, 0.6);
    assertNone(ciMainReplayMetrics(workloadOf([]), capacity, []).mainVerdictRate);
  });

  it("counts simulated hours only for jobs that start inside the window", () => {
    const workload = workloadOf([
      replayRun({ arrivalMinutes: -30 }),
      replayRun({ arrivalMinutes: 1440 }),
      replayRun({ arrivalMinutes: 60, jobs: [replayJob({ durationMinutes: 30 })] }),
    ]);
    const capacity = capacityOf({});
    strictEqual(
      ciMainReplayMetrics(workload, capacity, simulateCiMainReplay(workload, capacity)).hostedJobHoursPerDay,
      0.5
    );
  });

  it("leaves the current layout's workload unchanged", () => {
    const workload = workloadOf([replayRun({})]);
    strictEqual(ciMainReplayScenario("current-layout")(workload), workload);
  });
});

describe("ciMainReplayWorkload", () => {
  it.layer(NodeCrypto.layer)((it) => {
    it.effect("replays pull-request attempts and borrows a template for a main run that never ran", () =>
      Effect.gen(function* () {
        const corpus = syntheticCorpus();
        const report = yield* buildCiCertaintyReport(corpus);
        const workload = ciMainReplayWorkload(report)(corpus);
        strictEqual(workload.mainTemplates, 1);
        strictEqual(workload.days, 1);
        const pullRequests = A.filter(workload.runs, (run) => Str.equivalence(run.kind, "pull-request"));
        deepStrictEqual(
          A.map(pullRequests, (run) => [run.measured, run.arrivalMillis - millis("01:00:00"), A.length(run.jobs)]),
          [
            [true, 0, 3],
            [false, 20 * MINUTE, 1],
          ]
        );
        const mains = A.filter(workload.runs, (run) => Str.equivalence(run.kind, "main"));
        deepStrictEqual(
          A.map(mains, (run) => [Str.slice(0, 1)(run.headSha), run.docsOnly, A.length(run.jobs)]),
          [
            ["c", false, 2],
            ["d", false, 2],
            ["e", true, 2],
          ]
        );
        strictEqual(mains[2]?.arrivalMillis, millis("02:06:00"));
        const empty = ciMainReplayWorkload(CiCertaintyCorpus.make({ ...corpus, mainRunJobs: [] }), report);
        strictEqual(A.length(A.filter(empty.runs, (run) => Str.equivalence(run.kind, "main"))), 0);
      })
    );
  });
});

const edgeCorpus = (): CiCertaintyCorpus => {
  const prRun = windowRun(300, { conclusion: "success", created: "05:00:00", event: "pull_request", sha: sha("p") });
  const mainFirst = windowRun(400, { conclusion: "success", created: "03:00:00", event: "push", sha: sha("g") });
  const mainRepush = windowRun(403, { conclusion: "success", created: "03:20:00", event: "push", sha: sha("g") });
  const mainStranger = windowRun(401, { conclusion: "success", created: "03:30:00", event: "push", sha: sha("h") });
  const mainRerun = windowRun(405, {
    conclusion: "success",
    created: "03:39:00",
    event: "push",
    runAttempt: 2,
    sha: sha("j"),
  });
  return CiCertaintyCorpus.make({
    capturedAt: DateTime.makeUnsafe("2026-11-23T00:30:00Z"),
    mainCommits: [
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe(at("03:00:00")),
        docsOnly: false,
        runs: [mainRepush, mainFirst],
        sha: sha("g"),
      }),
      CiCertaintyMainCommit.make({
        committedAt: DateTime.makeUnsafe(at("03:40:00")),
        docsOnly: false,
        runs: [],
        sha: sha("i"),
      }),
    ],
    mainPushRuns: [mainFirst, mainRepush, mainStranger, mainRerun],
    mainRunJobs: [
      CiCertaintyRun.make({
        jobs: [workflowJob(40, { completed: "03:05:00", created: "03:00:00", runId: 400, started: "03:00:05" })],
        run: mainFirst,
        workflow: "check.yml",
      }),
      CiCertaintyRun.make({
        jobs: [
          workflowJob(41, { completed: "03:35:00", created: "03:30:00", runId: 401, started: "03:30:05" }),
          workflowJob(42, { completed: "03:36:00", created: "03:30:00", runId: 401, started: "03:30:05" }),
        ],
        run: mainStranger,
        workflow: "check.yml",
      }),
      CiCertaintyRun.make({
        jobs: [workflowJob(45, { completed: "03:41:00", created: "03:39:00", runId: 405, started: "03:39:05" })],
        run: mainRerun,
        workflow: "check.yml",
      }),
    ],
    pullRequestRuns: [
      CiCertaintyRun.make({
        jobs: [
          workflowJob(30, { completed: "05:01:00", created: "05:00:00", runId: 300, started: "05:00:05" }),
          workflowJob(31, {
            created: "not-a-time",
            runAttempt: 2,
            runId: 300,
            started: "05:10:00",
            completed: "05:11:00",
          }),
        ],
        run: prRun,
        workflow: "check.yml",
      }),
    ],
    requestCount: 3,
    requiredContexts: ["Lint"],
    since: DateTime.makeUnsafe(at("00:00:00")),
    until: DateTime.makeUnsafe("2026-11-23T00:00:00Z"),
  });
};

describe("ciMainReplayWorkload edges", () => {
  it.layer(NodeCrypto.layer)((it) => {
    it.effect("falls back to the run creation time and picks the nearest of several templates", () =>
      Effect.gen(function* () {
        const corpus = edgeCorpus();
        const report = yield* buildCiCertaintyReport(corpus);
        const workload = ciMainReplayWorkload(corpus, report);
        strictEqual(workload.mainTemplates, 2);
        const pullRequests = A.filter(workload.runs, (run) => Str.equivalence(run.kind, "pull-request"));
        deepStrictEqual(
          A.map(pullRequests, (run) => run.arrivalMillis),
          [millis("05:00:00"), millis("05:00:00")]
        );
        const mains = A.filter(workload.runs, (run) => Str.equivalence(run.kind, "main"));
        deepStrictEqual(
          A.map(mains, (run) => [run.arrivalMillis, A.length(run.jobs)]),
          [
            [millis("03:00:00"), 1],
            [millis("03:40:00"), 2],
          ]
        );
      })
    );
  });
});

describe("calibrateCiMainReplay", () => {
  const measured = (heavyP50: O.Option<number>, rate: O.Option<number>) =>
    CiMainReplayMetrics.make({
      firstWavePickup: CiCertaintyDistribution.make({
        max: O.none(),
        mean: O.none(),
        n: 0,
        p50: O.none(),
        p95: O.none(),
      }),
      heavyHeldHoursPerDay: 0,
      heavySlotHoursPerDay: 0,
      heavyWait: CiCertaintyDistribution.make({ max: O.none(), mean: O.none(), n: 1, p50: heavyP50, p95: heavyP50 }),
      hostedJobHoursPerDay: 0,
      mainCommits: 1,
      mainVerdictRate: rate,
      mainVerdicts: 1,
    });
  const workload = workloadOf([
    replayRun({
      jobs: [
        replayJob({ durationMinutes: 1, name: "Heavy Admission" }),
        replayJob({ durationMinutes: 6, name: "Heavy / Check", pool: "heavy", predecessor: O.some(0) }),
      ],
    }),
    replayRun({ arrivalMinutes: 30, kind: "main", measured: false }),
  ]);

  it("fits the boot that reproduces the measured heavy wait", () => {
    const calibration = calibrateCiMainReplay(workload, measured(O.some(5), O.some(1)), request({ boot: [0, 4, 8] }));
    strictEqual(calibration.candidates, 3);
    strictEqual(calibration.capacity.heavyBootMinutes, 4);
    assertSome(calibration.error.heavyWaitP50Minutes, 0);
    assertSome(calibration.error.mainVerdictRate, 0);
    strictEqual(calibration.loss, 0);
  });

  it("charges a full unit of loss for a number either side lacks", () => {
    const calibration = calibrateCiMainReplay(measured(O.none(), O.none()), request({ slots: [1, 2] }))(workload);
    assertNone(calibration.error.heavyWaitP50Minutes);
    strictEqual(calibration.loss, 3);
    strictEqual(calibration.capacity.heavySlots, 1);
  });
});

describe("buildCiMainReplayReport", () => {
  it.layer(NodeCrypto.layer)((it) => {
    it.effect("refuses a window whose main commits have no template to replay", () =>
      Effect.gen(function* () {
        const corpus = CiCertaintyCorpus.make({ ...syntheticCorpus(), mainRunJobs: [] });
        const error = yield* Effect.flip(buildCiMainReplayReport(corpus, request({})));
        expect(error).toBeInstanceOf(CiCommandError);
      })
    );

    it.effect("refuses the committed baseline corpus, which captured no main run jobs", () =>
      Effect.gen(function* () {
        const corpus = yield* decodeBaseline(baselineCorpus as unknown).pipe(Effect.orDie);
        const error = yield* Effect.flip(buildCiMainReplayReport(corpus, request({})));
        expect(error).toBeInstanceOf(CiCommandError);
      })
    );

    it.effect("counts a runnerless job once and orders runner events that share an instant", () =>
      Effect.gen(function* () {
        const base = syntheticCorpus();
        const extraRun = windowRun(110, {
          conclusion: "success",
          created: "06:00:00",
          event: "pull_request",
          sha: sha("q"),
        });
        const corpus = CiCertaintyCorpus.make({
          ...base,
          pullRequestRuns: [
            ...base.pullRequestRuns,
            CiCertaintyRun.make({
              jobs: [
                workflowJob(60, {
                  completed: "06:05:00",
                  created: "06:00:00",
                  runId: 110,
                  runner: null,
                  started: "06:01:00",
                }),
                workflowJob(61, { completed: "06:01:00", created: "06:00:00", runId: 110, started: "06:00:10" }),
                workflowJob(62, { completed: "06:04:00", created: "06:00:00", runId: 110, started: "06:01:00" }),
              ],
              run: extraRun,
              workflow: "check.yml",
            }),
          ],
        });
        const report = yield* buildCiMainReplayReport(corpus, request({}));
        strictEqual(report.observed.hostedPeakRunners, 2);
      })
    );

    it.effect("calibrates and projects a corpus with a main template", () =>
      Effect.gen(function* () {
        const corpus = syntheticCorpus();
        const report = yield* buildCiMainReplayReport(corpus, request({ boot: [0, 6], slots: [2, 6] }));
        strictEqual(report.calibration.candidates, 4);
        deepStrictEqual(
          A.map(report.projections, (projection) => [projection.scenario, projection.capacityLabel]),
          [
            ["current-layout", "calibrated"],
            ["current-layout", "policy"],
            ["current-layout", "hosted-observed-peak"],
            ["throughput-layout", "calibrated"],
            ["throughput-layout", "policy"],
            ["throughput-layout", "hosted-observed-peak"],
            ["redispatch", "calibrated"],
            ["redispatch", "policy"],
            ["redispatch", "hosted-observed-peak"],
          ]
        );
        strictEqual(report.projections[1]?.capacity.heavySlots, 2);
        deepStrictEqual(report.notCovered, CI_MAIN_REPLAY_NOT_COVERED);
        assertTrue(report.observed.hostedPeakRunners > 0);
        const markdown = renderCiMainReplayMarkdown(report);
        assertTrue(Str.includes("## Calibration (current layout against the measured week)")(markdown));
        assertTrue(Str.includes("current-layout @ policy")(markdown));
      })
    );
  });
});

describe("renderCiMainReplayMarkdown", () => {
  const distribution = (p95: O.Option<number>) =>
    CiCertaintyDistribution.make({ max: p95, mean: p95, n: O.isSome(p95) ? 1 : 0, p50: p95, p95 });
  const metrics = (p95: O.Option<number>, rate: O.Option<number>) =>
    CiMainReplayMetrics.make({
      firstWavePickup: distribution(p95),
      heavyHeldHoursPerDay: 2,
      heavySlotHoursPerDay: 1,
      heavyWait: distribution(p95),
      hostedJobHoursPerDay: 3,
      mainCommits: 2,
      mainVerdictRate: rate,
      mainVerdicts: 1,
    });

  it("signs the calibration error and writes n/a for absent numbers", () => {
    const capacity = capacityOf({ heavyBootMinutes: 7, heavySlots: 5 });
    const markdown = renderCiMainReplayMarkdown(
      CiMainReplayReport.make({
        calibration: CiMainReplayCalibration.make({
          candidates: 1,
          capacity,
          error: CiMainReplayCalibrationError.make({
            firstWavePickupP95Minutes: O.some(1.5),
            heavySlotHoursPerDay: -1,
            heavyWaitP50Minutes: O.some(-1),
            heavyWaitP95Minutes: O.none(),
            mainVerdictRate: O.some(-0.083),
          }),
          loss: 0.3,
          measured: metrics(O.some(2), O.some(0.5)),
          simulated: metrics(O.none(), O.none()),
        }),
        capturedAt: DateTime.makeUnsafe("2026-11-29T00:00:00Z"),
        days: 7,
        notCovered: ["one gap"],
        observed: CiMainReplayObserved.make({
          heavyPeakRunners: 13,
          hostedPeakRunners: 60,
          jobs: 10,
          mainCommits: 2,
          mainTemplates: 1,
          pullRequestAttempts: 3,
        }),
        projections: [
          CiMainReplayProjection.make({
            capacity,
            capacityLabel: "calibrated",
            heavyOfferedHoursPerDay: 1.234,
            mainRedispatches: 3,
            metrics: metrics(O.some(2), O.some(0.5)),
            scenario: "redispatch",
          }),
        ],
        scorecardCertified: false,
        since: DateTime.makeUnsafe("2026-11-21T00:00:00Z"),
        until: DateTime.makeUnsafe("2026-11-28T00:00:00Z"),
      })
    );
    assertTrue(Str.includes("first-wave pickup p95 +1.5 min, heavy wait p50 -1 min, heavy wait p95 n/a")(markdown));
    assertTrue(Str.includes("main verdict rate -8.3 pts")(markdown));
    assertTrue(Str.includes("scorecard certified: no")(markdown));
    assertTrue(Str.includes("| simulated | n/a | n/a | n/a | n/a (1 of 2) | 1 | 2 | 3 |")(markdown));
    assertTrue(Str.includes("| measured (scorecard) | 2 min | 2 min | 2 min | 50% (1 of 2) | 1 | 2 | 3 |")(markdown));
    assertTrue(Str.includes("| redispatch @ calibrated | 3 | 1.23 |")(markdown));
    assertTrue(Str.includes("- one gap")(markdown));
  });

  it("signs a positive verdict-rate error with a plus and writes n/a without one", () => {
    const capacity = capacityOf({});
    const render = (mainVerdictRate: O.Option<number>) =>
      renderCiMainReplayMarkdown(
        CiMainReplayReport.make({
          calibration: CiMainReplayCalibration.make({
            candidates: 1,
            capacity,
            error: CiMainReplayCalibrationError.make({
              firstWavePickupP95Minutes: O.none(),
              heavySlotHoursPerDay: 0,
              heavyWaitP50Minutes: O.none(),
              heavyWaitP95Minutes: O.none(),
              mainVerdictRate,
            }),
            loss: 0,
            measured: metrics(O.none(), O.none()),
            simulated: metrics(O.none(), O.none()),
          }),
          capturedAt: DateTime.makeUnsafe("2026-11-29T00:00:00Z"),
          days: 1,
          notCovered: [],
          observed: CiMainReplayObserved.make({
            heavyPeakRunners: 0,
            hostedPeakRunners: 0,
            jobs: 0,
            mainCommits: 0,
            mainTemplates: 0,
            pullRequestAttempts: 0,
          }),
          projections: [],
          scorecardCertified: true,
          since: DateTime.makeUnsafe("2026-11-21T00:00:00Z"),
          until: DateTime.makeUnsafe("2026-11-22T00:00:00Z"),
        })
      );
    const positive = O.some(0.05).pipe(render);
    const absent = O.none<number>().pipe(render);
    assertTrue(Str.includes("main verdict rate +5 pts")(positive));
    assertTrue(Str.includes("main verdict rate n/a")(absent));
  });
});

const commandLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, MemoryFileSystem.layer, TestConsole.layer);
const runReplayCommand = Command.runWith(ciMainReplayCommand, { version: "0.0.0" });

const writeSyntheticCorpus = Effect.fn("TestCiMainReplay.writeCorpus")(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory("/replay", { recursive: true });
  const encoded = yield* encodeCorpusJson(syntheticCorpus()).pipe(Effect.orDie);
  yield* fs.writeFileString(path, encoded);
});

describe("ciMainReplayCommand", () => {
  it.layer(commandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("prints the JSON report and writes the Markdown beside it", () =>
      Effect.gen(function* () {
        yield* writeSyntheticCorpus("/replay/corpus.json");
        yield* runReplayCommand([
          "--corpus",
          "/replay/corpus.json",
          "--json",
          "--out",
          "/replay/replay.md",
          "--calibration-heavy-slots",
          "1, 2",
          "--calibration-boot-minutes",
          "0,5",
        ]);
        const logged = yield* TestConsole.logLines;
        const lines = A.filter(logged, P.isString);
        const report = yield* decodeReportJson(A.last(lines).pipe(O.getOrElse(() => ""))).pipe(Effect.orDie);
        strictEqual(report.calibration.candidates, 4);
        strictEqual(report.projections[1]?.capacity.hostedSlots, CI_MAIN_REPLAY_HOSTED_CEILING);
        const fs = yield* FileSystem.FileSystem;
        const written = yield* fs.readFileString("/replay/replay.md");
        assertTrue(Str.startsWith("# Merge-timestamp replay")(written));
      })
    );

    it.effect("prints Markdown by default", () =>
      Effect.gen(function* () {
        yield* writeSyntheticCorpus("/replay/default.json");
        yield* runReplayCommand(["--corpus", "/replay/default.json"]);
        const logged = yield* TestConsole.logLines;
        const lines = A.filter(logged, P.isString);
        const printed = A.last(lines).pipe(O.getOrElse(() => ""));
        assertTrue(Str.startsWith("# Merge-timestamp replay")(printed));
      })
    );

    it.effect("refuses a malformed calibration list and an impossible capacity", () =>
      Effect.gen(function* () {
        yield* writeSyntheticCorpus("/replay/bad.json");
        const malformed = yield* Effect.exit(
          runReplayCommand(["--corpus", "/replay/bad.json", "--calibration-boot-minutes", "4,soon"])
        );
        assertTrue(Exit.isFailure(malformed));
        const impossible = yield* Effect.exit(
          runReplayCommand(["--corpus", "/replay/bad.json", "--hosted-slots", "0"])
        );
        assertTrue(Exit.isFailure(impossible));
        const missing = yield* Effect.exit(runReplayCommand(["--corpus", "/replay/missing.json"]));
        assertTrue(Exit.isFailure(missing));
      })
    );
  });
});

describe("CiMainReplayCorpusSourceLive", () => {
  it.layer(CiMainReplayCorpusSourceLive.pipe(Layer.provideMerge(MemoryFileSystem.layer)), { timeout: "30 seconds" })(
    (it) => {
      it.effect("fails with the corpus path when the file does not decode", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory("/replay", { recursive: true });
          yield* fs.writeFileString("/replay/broken.json", "{}");
          const source = yield* CiMainReplayCorpusSource;
          const error = yield* Effect.flip(source.load("/replay/broken.json"));
          expect(error).toBeInstanceOf(CiCommandError);
          assertFalse(Str.isEmpty(error.message));
        })
      );
    }
  );
});
