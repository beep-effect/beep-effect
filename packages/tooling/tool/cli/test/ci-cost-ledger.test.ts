import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import {
  CiLedgerLanePlan,
  CiLedgerPartitionProof,
  CiLedgerRun,
  CiLedgerTestPlan,
  CiWorkflowJob,
  ciLedgerLogReads,
  foldCiLedgerRun,
  jobNameToLane,
  parseCiLedgerPartitionProofs,
  parseCiLedgerTestPlan,
  readCiLedgerRunLogs,
  withCiGithub,
} from "@beep/repo-cli/commands/Ci";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import referenceRuns from "./fixtures/ci-cost-ledger/reference-runs.json" with { type: "json" };
import { githubFetch, reply } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { GithubFetchCall } from "./support/GithubFetch.ts";

const decodeReferenceRuns = S.decodeUnknownEffect(S.Struct({ runs: S.Array(CiLedgerRun) }));

const T0 = "2026-11-14T10:00:00Z";
const at = (seconds: number): string => DateTime.formatIso(DateTime.add(DateTime.makeUnsafe(T0), { seconds }));
const job = (
  id: number,
  name: string,
  startSeconds: number,
  endSeconds: number,
  overrides: Partial<{
    readonly attempt: number;
    readonly conclusion: string;
    readonly labels: ReadonlyArray<string>;
  }> = {}
): CiWorkflowJob =>
  CiWorkflowJob.make({
    completed_at: at(endSeconds),
    conclusion: overrides.conclusion ?? "success",
    created_at: at(startSeconds),
    id,
    labels: overrides.labels ?? ["ubuntu-24.04"],
    name,
    run_attempt: overrides.attempt ?? 1,
    run_id: 7,
    started_at: at(startSeconds),
    status: "completed",
  });

const lanePlan = (
  lane: "test-unit" | "test-integration",
  partitions: ReadonlyArray<string>,
  selectedTasks: O.Option<number>
): CiLedgerLanePlan => CiLedgerLanePlan.make({ lane, partitions, selectedTasks, laneTasks: O.some(24) });

const legVerdicts = (run: CiLedgerRun): ReadonlyArray<readonly [string, "empty" | "selected" | "undetermined"]> =>
  A.map(run.jobs, (leg) => {
    const row = foldCiLedgerRun(CiLedgerRun.make({ ...run, jobs: [leg] }));
    return [leg.name, O.isNone(row.emptyLegMs) ? "undetermined" : row.emptyLegs === 1 ? "empty" : "selected"] as const;
  });

describe("jobNameToLane", () => {
  it("joins partition, caller, earlier and overflow job names to their lane, and support jobs to none", () => {
    const lanes: ReadonlyArray<readonly [string, string | null]> = [
      ["Heavy / Check", "check"],
      ["Lint (lint-a)", "lint"],
      ["Test Unit (repo-cli-1)", "test-unit"],
      ["Security", "security"],
      ["PR Size Label", null],
      ["Test Integration (lps-int-1)", "test-integration"],
      ["Test Integration (int-rest)", "test-integration"],
      ["Heavy / Test Integration", "test-integration"],
      ["Test Integration Partitions", "test-integration"],
      ["Coverage Artifact Migration", "coverage"],
      ["Build", "build"],
      ["Property Laws (property-a)", "property"],
      ["Test Integration", null],
      ["Test Plan", null],
      ["Test Unit (repo-cli-1) / Overflow", "test-unit"],
      ["Heavy / Test Integration / Overflow", "test-integration"],
      ["Heavy / Effect Diagnostics", null],
    ];
    deepStrictEqual(
      A.map(lanes, ([name]) => [name, O.getOrNull(jobNameToLane(name))] as const),
      lanes
    );
  });
});

describe("foldCiLedgerRun", () => {
  it.effect("finds the one empty leg among a full push matrix, a documentation-only run and a pull request", () =>
    Effect.gen(function* () {
      const { runs } = yield* decodeReferenceRuns(referenceRuns);
      deepStrictEqual(
        A.map(runs, (run) => {
          const row = foldCiLedgerRun(run);
          return [row.emptyLegMs, row.emptyLegs] as const;
        }),
        [
          [O.some(0), 0],
          [O.some(0), 0],
          [O.some(118_000), 1],
        ]
      );
    })
  );

  it("counts each empty partition once: no umbrella, wrapper, rerun copy, skipped job or other lane", () => {
    const partitionsRun = [
      job(1, "Test Integration (lps-int-1)", 0, 300),
      job(2, "Test Integration (int-rest)", 0, 120),
      job(3, "Test Unit (unit-a) / Overflow", 20, 380, { labels: ["beep-fleet-overflow"] }),
      CiWorkflowJob.make({ ...job(4, "Test Unit (unit-b)", 0, 0), completed_at: null, started_at: null }),
    ];
    const umbrella = job(5, "Heavy / Test Integration", 300, 310);
    const rerunCopy = job(6, "Test Integration (lps-int-1)", 0, 300, { attempt: 2 });
    const wrapperWithoutRunner = job(7, "Test Unit (unit-a)", 0, 400, { labels: [] });
    const skipped = job(8, "Test Unit (repo-cli-1)", 0, 60, { conclusion: "skipped" });
    const otherJobs = [job(9, "Test Plan", 0, 60), job(10, "Knip", 0, 30), job(11, "Lint", 0, 40)];
    const row = foldCiLedgerRun(
      CiLedgerRun.make({
        jobs: [...partitionsRun, umbrella, rerunCopy, wrapperWithoutRunner, skipped, ...otherJobs],
        testPlan: CiLedgerTestPlan.makeOption({
          lanes: [
            lanePlan("test-integration", ["lps-int-1", "int-rest"], O.some(0)),
            lanePlan("test-unit", ["unit-a", "unit-b", "repo-cli-1"], O.some(0)),
          ],
        }),
      })
    );
    strictEqual(row.emptyLegs, 4);
    assertSome(row.emptyLegMs, (300 + 120 + 360) * 1000);
  });

  it("judges each leg by its own line, then by the plan, else undetermined", () => {
    const jobs = [
      job(1, "Test Integration (lps-int-2)", 0, 60),
      job(2, "Test Integration (int-rest)", 0, 60),
      job(3, "Test Unit (unit-b)", 0, 60),
    ];
    const noTaskSelected = CiLedgerRun.make({
      jobs,
      testPlan: CiLedgerTestPlan.makeOption({
        lanes: [
          lanePlan("test-integration", ["lps-int-2", "int-rest"], O.some(0)),
          lanePlan("test-unit", [], O.none()),
        ],
      }),
    });
    deepStrictEqual(legVerdicts(noTaskSelected), [
      ["Test Integration (lps-int-2)", "empty"],
      ["Test Integration (int-rest)", "empty"],
      ["Test Unit (unit-b)", "undetermined"],
    ]);
    assertNone(foldCiLedgerRun(noTaskSelected).emptyLegMs);
    const catchAllLineUnread = CiLedgerRun.make({
      jobs,
      partitionProofs: [
        CiLedgerPartitionProof.make({ lane: "test-unit", partition: "unit-b", partitionTasks: 0, selectedTasks: 9 }),
      ],
      testPlan: CiLedgerTestPlan.makeOption({
        lanes: [lanePlan("test-integration", ["lps-int-2", "int-rest"], O.none())],
      }),
    });
    deepStrictEqual(legVerdicts(catchAllLineUnread), [
      ["Test Integration (lps-int-2)", "selected"],
      ["Test Integration (int-rest)", "undetermined"],
      ["Test Unit (unit-b)", "empty"],
    ]);
    deepStrictEqual(
      A.map(legVerdicts(CiLedgerRun.make({ jobs })), ([, verdict]) => verdict),
      ["undetermined", "undetermined", "undetermined"]
    );
  });

  it("settles the catch-all partition by its own selection line", () => {
    const run = CiLedgerRun.make({
      jobs: [job(1, "Test Integration (lps-int-1)", 0, 60), job(2, "Test Integration (int-rest)", 0, 120)],
      testPlan: CiLedgerTestPlan.makeOption({
        lanes: [lanePlan("test-integration", ["lps-int-1", "int-rest"], O.some(3))],
      }),
    });
    assertNone(foldCiLedgerRun(run).emptyLegMs);
    const proof = CiLedgerPartitionProof.make({
      lane: "test-integration",
      partition: "int-rest",
      partitionTasks: 2,
      selectedTasks: 3,
    });
    assertSome(foldCiLedgerRun(CiLedgerRun.make({ ...run, partitionProofs: [proof] })).emptyLegMs, 0);
  });

  it("judges a push leg by the plan of every partition it runs", () => {
    const planned = (partitions: ReadonlyArray<string>) =>
      CiLedgerRun.make({
        jobs: [job(1, "Test Unit (repo-cli-1+repo-cli-6)", 0, 60), job(2, "Test Unit (unit-a)", 0, 60)],
        testPlan: CiLedgerTestPlan.makeOption({ lanes: [lanePlan("test-unit", partitions, O.some(9))] }),
      });
    deepStrictEqual(legVerdicts(planned(["repo-cli-1", "repo-cli-6", "unit-a"])), [
      ["Test Unit (repo-cli-1+repo-cli-6)", "selected"],
      ["Test Unit (unit-a)", "selected"],
    ]);
    deepStrictEqual(legVerdicts(planned(["repo-cli-1", "unit-a"])), [
      ["Test Unit (repo-cli-1+repo-cli-6)", "undetermined"],
      ["Test Unit (unit-a)", "selected"],
    ]);
  });
});

describe("test plan log lines", () => {
  it("reads a pull-request plan with its step counts and a push plan without them", () => {
    const pullRequest = A.join(
      [
        "2026-11-14T14:32:20.1Z [ci] test-unit plan: 1 partition(s) for 3 selected task(s) of 201: unit-a",
        "2026-11-14T14:32:20.2Z [ci] test-integration plan: 1 partition(s) for 0 selected task(s) of 24: int-rest",
        "2026-11-14T14:32:21.0Z test_unit: 1 of 24 partitions: unit-a",
        "2026-11-14T14:32:21.1Z test_integration: 1 of 20 partitions: int-rest",
      ],
      "\n"
    );
    assertSome(
      parseCiLedgerTestPlan(pullRequest),
      CiLedgerTestPlan.make({
        lanes: [
          CiLedgerLanePlan.make({
            lane: "test-unit",
            laneTasks: O.some(201),
            partitions: ["unit-a"],
            selectedTasks: O.some(3),
          }),
          CiLedgerLanePlan.make({
            lane: "test-integration",
            laneTasks: O.some(24),
            partitions: ["int-rest"],
            selectedTasks: O.some(0),
          }),
        ],
      })
    );
    assertSome(
      parseCiLedgerTestPlan("2026-11-14T14:22:00Z test_unit: 0 of 24 partitions: "),
      CiLedgerTestPlan.make({ lanes: [CiLedgerLanePlan.make({ lane: "test-unit", partitions: [] })] })
    );
    assertNone(parseCiLedgerTestPlan('echo "${name}: $(jq --raw-output length) of partitions"'));
  });

  it("reads a partition's selection line", () => {
    deepStrictEqual(
      parseCiLedgerPartitionProofs(
        "x\n2026-11-14T14:35:00Z [ci] test-integration partition union proved: 24 executable tasks, 0 selected, 0 in int-rest.\n"
      ),
      [
        CiLedgerPartitionProof.make({
          lane: "test-integration",
          partition: "int-rest",
          partitionTasks: 0,
          selectedTasks: 0,
        }),
      ]
    );
  });
});

const REPLACED_TEST_PLAN_JOB = 1;
const CATCH_ALL_JOB = 2;
const UNSERVED_CATCH_ALL_JOB = 4;
const RERUN_TEST_PLAN_JOB = 5;

const rerunJobs = [
  job(REPLACED_TEST_PLAN_JOB, "Test Plan", 0, 60),
  job(CATCH_ALL_JOB, "Test Integration (int-rest)", 0, 120),
  job(3, "Lint", 0, 90),
  job(RERUN_TEST_PLAN_JOB, "Test Plan", 600, 660, { attempt: 2 }),
  job(6, "Test Integration (int-rest)", 0, 120, { attempt: 2 }),
  job(7, "Lint", 0, 90, { attempt: 2 }),
];

const LOGS: Readonly<Record<string, string>> = {
  [`${RERUN_TEST_PLAN_JOB}`]:
    "2026-11-14T10:10:30Z [ci] test-integration plan: 1 partition(s) for 0 selected task(s) of 24: int-rest\n2026-11-14T10:00:31Z test_integration: 1 of 20 partitions: int-rest\n",
  [`${CATCH_ALL_JOB}`]:
    "2026-11-14T10:01:00Z [ci] test-integration partition union proved: 24 executable tasks, 0 selected, 0 in int-rest.\n",
};

const serveLog = (call: GithubFetchCall): unknown =>
  O.match(
    O.flatMap(Str.match(/\/actions\/jobs\/(\d+)\/logs$/)(call.url.pathname), (groups) =>
      O.fromUndefinedOr(LOGS[groups[1] ?? ""])
    ),
    { onNone: () => reply(404)({ message: "Not Found" }), onSome: (log) => log }
  );

const withLogsServed =
  (github: ReturnType<typeof githubFetch>) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    program.pipe(
      withCiGithub("/repo"),
      Effect.provideService(GithubTransportFetch, O.some(github.fetch)),
      provideSpawner(
        ScriptedSpawner.make((command, args) =>
          A.join([command, ...args], " ") === "gh auth token"
            ? { stdout: "ghs_fixture\n" }
            : { exit: 1, stderr: "a log read spawns only gh auth token" }
        )
      ),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ GH_REPO: "beep-effect/beep-effect" })
      )
    );

describe("readCiLedgerRunLogs", () => {
  it.effect("reads the re-executed Test Plan and the catch-all log, not the attempt a rerun replaced", () => {
    const github = githubFetch(serveLog);
    return Effect.gen(function* () {
      const logs = yield* readCiLedgerRunLogs(rerunJobs);
      deepStrictEqual(
        A.map(github.calls, (call) => call.url.pathname),
        [
          `/repos/beep-effect/beep-effect/actions/jobs/${RERUN_TEST_PLAN_JOB}/logs`,
          `/repos/beep-effect/beep-effect/actions/jobs/${CATCH_ALL_JOB}/logs`,
        ]
      );
      strictEqual(ciLedgerLogReads(rerunJobs), 2);
      strictEqual(logs.partitionProofs.length, 1);
      const row = foldCiLedgerRun(CiLedgerRun.make({ ...logs, jobs: rerunJobs }));
      strictEqual(row.emptyLegs, 1);
      assertSome(row.emptyLegMs, 120_000);
    }).pipe(withLogsServed(github));
  });

  it.effect("leaves a missing Test Plan job and an unserved log absent, so the leg stays undetermined", () => {
    const jobs = [job(UNSERVED_CATCH_ALL_JOB, "Test Integration (int-rest)", 0, 120)];
    return Effect.gen(function* () {
      strictEqual(ciLedgerLogReads(jobs), 1);
      const logs = yield* readCiLedgerRunLogs(jobs);
      assertNone(logs.testPlan);
      deepStrictEqual(logs.partitionProofs, []);
      assertNone(foldCiLedgerRun(CiLedgerRun.make({ ...logs, jobs })).emptyLegMs);
    }).pipe(withLogsServed(githubFetch(serveLog)));
  });
});
