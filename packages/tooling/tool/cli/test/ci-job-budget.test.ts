import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  CI_JOB_BUDGET_SECONDS,
  CiCommandError,
  CiJobBudgetRun,
  CiJobBudgetRunJobs,
  CiJobBudgetSample,
  CiLaneTimingGithubClient,
  CiWorkflowJob,
  ciJobBudgetCommand,
  ciJobBudgetReport,
  ciJobBudgetRuns,
  ciJobsOverBudget,
  hasEveryCiJobBudgetRun,
  hasEveryCiJobBudgetTime,
  measureCiJobBudget,
  renderCiJobBudgetSummary,
  splitCiJobBudgetRuns,
} from "@beep/repo-cli/commands/Ci";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { githubFetch } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { parseWorkflowYaml } from "./support/WorkflowYaml.ts";

const STARTED_AT = DateTime.makeUnsafe("2026-12-20T00:00:00Z");
const NOW = DateTime.makeUnsafe("2026-12-24T12:00:00Z");

const job = (name: string, seconds: number, overrides: Partial<CiWorkflowJob> = {}) =>
  CiWorkflowJob.make({
    completed_at: DateTime.formatIso(DateTime.add(STARTED_AT, { seconds })),
    conclusion: "success",
    created_at: DateTime.formatIso(STARTED_AT),
    id: seconds,
    name,
    run_attempt: 1,
    run_id: 1,
    started_at: DateTime.formatIso(STARTED_AT),
    status: "completed",
    steps: [],
    ...overrides,
  });

const run = (id: number, overrides: Partial<CiJobBudgetRun> = {}) =>
  CiJobBudgetRun.make({
    conclusion: "success",
    created_at: DateTime.formatIso(NOW),
    event: "push",
    head_branch: "main",
    head_repository: { id: 7 },
    id,
    run_attempt: 1,
    updated_at: DateTime.formatIso(NOW),
    ...overrides,
  });

const cancelledRun = (id: number, seconds: number, overrides: Partial<CiJobBudgetRun> = {}) =>
  run(id, {
    conclusion: "cancelled",
    updated_at: DateTime.formatIso(DateTime.add(NOW, { seconds })),
    ...overrides,
  });

const killedJob = (name: string, seconds: number, overrides: Partial<CiWorkflowJob> = {}) =>
  job(name, seconds, { conclusion: "cancelled", runner_name: "GitHub Actions 7", ...overrides });

const daysBeforeNow = (days: number) => DateTime.formatIso(DateTime.subtract(NOW, { days }));

const dailyRuns = (count: number) => A.makeBy(count, (id) => run(id, { created_at: daysBeforeNow(id) }));

const pullRequestRun = (id: number, head_branch: string, overrides: Partial<CiJobBudgetRun> = {}) =>
  run(id, { event: "pull_request", head_branch, ...overrides });

const listingOf = (workflow_runs: ReadonlyArray<CiJobBudgetRun>, total_count = A.length(workflow_runs)) => ({
  total_count,
  workflow_runs,
});

const idsOf = (runs: ReadonlyArray<CiJobBudgetRun>) => A.map(runs, ({ id }) => id);

const runJobs = (jobs: ReadonlyArray<CiWorkflowJob>, daysAgo = 0, conclusion = "success") =>
  CiJobBudgetRunJobs.make({ conclusion, created_at: daysBeforeNow(daysAgo), jobs });

const sampleOf = (runs: ReadonlyArray<CiJobBudgetRunJobs>) =>
  CiJobBudgetSample.make({ population: "main", runs, workflow: "Check" });

const check = (runs: ReadonlyArray<ReadonlyArray<CiWorkflowJob>>) => sampleOf(A.map(runs, (jobs) => runJobs(jobs)));

const verdictsOf = (sample: CiJobBudgetSample) =>
  A.map(ciJobBudgetReport([sample]).rows, ({ job, medianSeconds, samples, slowestSeconds, verdict }) => ({
    job,
    medianSeconds,
    samples,
    slowestSeconds,
    verdict,
  }));

const CHECK_WORKFLOW = { id: 1, name: "Check", path: ".github/workflows/check.yml" };
const DELETED_WORKFLOW = { id: 2, name: "Queue Lab", path: ".github/workflows/queue-lab.yml" };
const GITHUB_WORKFLOW = { id: 3, name: "Dependabot Updates", path: "dynamic/dependabot/dependabot-updates" };

interface GithubAnswers {
  readonly firstAttempts: (endpoint: string) => unknown;
  readonly jobs: (endpoint: string) => unknown;
  readonly runs: (endpoint: string) => unknown;
  readonly workflows: unknown;
}

const answersWith = (answers: Partial<GithubAnswers> = {}): GithubAnswers => ({
  firstAttempts: () => undefined,
  jobs: () => ({ jobs: [job("Docgen", 100)], total_count: 1 }),
  runs: () => listingOf([]),
  workflows: { total_count: 3, workflows: [CHECK_WORKFLOW, DELETED_WORKFLOW, GITHUB_WORKFLOW] },
  ...answers,
});

const answerFor = (answers: GithubAnswers, endpoint: string): unknown =>
  Str.endsWith("/attempts/1")(endpoint)
    ? answers.firstAttempts(endpoint)
    : Str.includes("/actions/runs/")(endpoint)
      ? answers.jobs(endpoint)
      : Str.includes("/runs?")(endpoint)
        ? answers.runs(endpoint)
        : answers.workflows;

const CANCELLED_PAGE = A.makeBy(100, (id) => run(id, { conclusion: "cancelled" }));

const isCheckOnMain = (endpoint: string) =>
  Str.includes("/workflows/1/")(endpoint) && Str.includes("branch=main")(endpoint);

const hiddenByCancelledRuns =
  (total: number, page: (page: number) => ReadonlyArray<CiJobBudgetRun>) => (endpoint: string) =>
    isCheckOnMain(endpoint)
      ? listingOf(page(Number(pipe(endpoint, Str.split("&page="), A.lastNonEmpty))), total)
      : listingOf([]);

const SKIPPED_PAGE = A.makeBy(100, (id) => run(id, { conclusion: "skipped" }));

const hiddenBySkippedRuns = (served: Readonly<Record<string, ReadonlyArray<CiJobBudgetRun>>>) => (endpoint: string) =>
  !isCheckOnMain(endpoint)
    ? listingOf([])
    : Str.includes("status=completed&")(endpoint)
      ? listingOf(SKIPPED_PAGE, 2000)
      : listingOf(
          pipe(
            R.toEntries(served),
            A.findFirst(([status]) => Str.includes(`status=${status}&`)(endpoint)),
            O.match({ onNone: () => A.empty<CiJobBudgetRun>(), onSome: ([, runs]) => runs })
          )
        );

const measureWith = Effect.fn("CiJobBudgetTest.measureWith")(function* (
  answers: GithubAnswers,
  endpoints: Array<string> = []
) {
  yield* NOW.pipe(DateTime.toEpochMillis, TestClock.setTime);
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory("/repo/.github/workflows", { recursive: true });
  yield* fs.writeFileString("/repo/.github/workflows/check.yml", "name: Check\n");
  return yield* measureCiJobBudget("/repo").pipe(
    Effect.provideService(
      CiLaneTimingGithubClient,
      CiLaneTimingGithubClient.of({
        getJson: Effect.fn("CiJobBudgetTest.getJson")(function* (endpoint) {
          endpoints.push(endpoint);
          const answer = answerFor(answers, endpoint);
          return answer === undefined ? yield* CiCommandError.make({ message: "GitHub did not answer" }) : answer;
        }),
      })
    )
  );
});

const MeasureLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);

// decision: every-job-but-a-deploy-is-killed-at-seven-minutes
const JOB_KILL_LIMIT_MINUTES = 7;
const DEPLOY_KILL_LIMIT_MINUTES = 40;

const DEPLOY_JOBS = [
  "deploy-beep-effect-web.yml:deploy",
  "deploy-ci-runners.yml:deploy",
  "deploy-cost-controls.yml:deploy",
  "deploy-infra-github.yml:deploy",
  "deploy-oip-web-infra.yml:deploy",
  "deploy-turbo-cache.yml:deploy",
  "vercel-deploy.yml:deploy",
];

const decodeWorkflowLimits = S.decodeUnknownEffect(
  S.Struct({
    jobs: S.Record(
      S.String,
      S.Struct({ "timeout-minutes": S.OptionFromOptionalKey(S.Finite), uses: S.OptionFromOptionalKey(S.String) })
    ),
  })
);

it.layer(NodeServices.layer, { timeout: "30 seconds" })("ci job kill limit", (it) => {
  it.effect("kills every job that is not a deploy after at most seven minutes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* findRepoRoot();
      const directory = path.join(root, ".github/workflows");
      const entries = yield* fs.readDirectory(directory);
      const limitsPerFile = yield* Effect.forEach(
        A.filter(entries, (file) => /\.ya?ml$/u.test(file)),
        Effect.fnUntraced(function* (file) {
          const text = yield* fs.readFileString(path.join(directory, file));
          const { jobs } = yield* decodeWorkflowLimits(parseWorkflowYaml(text));
          return A.map(
            A.filter(R.toEntries(jobs), ([, { uses }]) => O.isNone(uses)),
            ([id, limit]) => ({ job: `${file}:${id}`, minutes: limit["timeout-minutes"] })
          );
        }),
        { concurrency: 1 }
      );
      const limits = A.flatten(limitsPerFile);
      const slowerThan = (limit: number) =>
        A.map(
          A.filter(limits, ({ minutes }) => !O.exists(minutes, (value) => value <= limit)),
          ({ job }) => job
        );

      expect(A.length(limits)).toBeGreaterThan(A.length(DEPLOY_JOBS));
      expect(A.map(limits, ({ job }) => job)).toEqual(expect.arrayContaining(DEPLOY_JOBS));
      expect(A.difference(slowerThan(JOB_KILL_LIMIT_MINUTES), DEPLOY_JOBS)).toStrictEqual([]);
      expect(slowerThan(DEPLOY_KILL_LIMIT_MINUTES)).toStrictEqual([]);
    })
  );
});

describe("ci job budget runs", () => {
  it("measures finished runs of main and leaves unfinished and early cancelled ones out", () => {
    const runs = [
      cancelledRun(9, 299),
      run(8, { conclusion: "failure" }),
      run(7, { conclusion: null }),
      run(6, { conclusion: "timed_out" }),
      run(5),
      pullRequestRun(4, "main"),
    ];

    expect(idsOf(ciJobBudgetRuns(runs, "main"))).toEqual([8, 6, 5]);
    expect(idsOf(pipe(runs, ciJobBudgetRuns("pull-request")))).toEqual([4]);
  });

  it("chooses a run cancelled after five minutes, because a killed job may have ended it", () => {
    const runs = [
      cancelledRun(9, 300),
      cancelledRun(8, 420, { event: "schedule" }),
      cancelledRun(7, 420, { event: "pull_request" }),
    ];

    expect(idsOf(ciJobBudgetRuns(runs, "main"))).toEqual([9, 8]);
    expect(idsOf(ciJobBudgetRuns(runs, "pull-request"))).toEqual([]);
  });

  it("counts a pull request once, with its newest run", () => {
    const runs = [pullRequestRun(4, "slow"), pullRequestRun(3, "slow"), pullRequestRun(2, "quick"), run(1)];

    expect(idsOf(ciJobBudgetRuns(runs, "pull-request"))).toEqual([4, 2]);
  });

  it("counts branches of the same name apart when they come from two forks or from deleted ones", () => {
    const runs = [
      pullRequestRun(6, "main", { head_repository: { id: 8 } }),
      pullRequestRun(5, "main", { head_repository: { id: 9 } }),
      pullRequestRun(4, "main", { head_repository: { id: 8 } }),
      pullRequestRun(3, "main", { head_repository: null }),
      pullRequestRun(2, "main", { head_repository: null }),
    ];

    expect(idsOf(ciJobBudgetRuns(runs, "pull-request"))).toEqual([6, 5, 3, 2]);
  });

  it("stops at 36 finished runs and gives a cancelled one no place among them", () => {
    const finished = A.makeBy(40, (id) => run(id));
    const measured = ciJobBudgetRuns(finished, "main");
    const withCancelled = ciJobBudgetRuns([cancelledRun(99, 420), ...finished], "main");

    expect(idsOf(measured)).toEqual(A.range(0, 35));
    expect(hasEveryCiJobBudgetRun(measured)).toBe(true);
    expect(hasEveryCiJobBudgetRun(A.drop(measured, 1))).toBe(false);
    expect(idsOf(withCancelled)).toEqual([99, ...A.range(0, 35)]);
    expect(hasEveryCiJobBudgetRun(withCancelled)).toBe(true);
    expect(hasEveryCiJobBudgetRun(A.dropRight(withCancelled, 1))).toBe(false);
  });

  it("sets the runs of the last three days apart, and at least nine", () => {
    const busy = [
      ...A.makeBy(12, (id) => run(id)),
      ...A.map(dailyRuns(6), ({ created_at, id }) => run(100 + id, { created_at })),
    ];
    const [newestOfBusy, olderOfBusy] = splitCiJobBudgetRuns(busy);
    const [newestOfDaily, olderOfDaily] = splitCiJobBudgetRuns(dailyRuns(12));

    expect(idsOf(newestOfBusy)).toEqual([...A.range(0, 11), 100, 101, 102, 103]);
    expect(idsOf(olderOfBusy)).toEqual([104, 105]);
    expect(idsOf(newestOfDaily)).toEqual(A.range(0, 8));
    expect(idsOf(olderOfDaily)).toEqual([9, 10, 11]);
  });

  it("counts those days and those nine from finished runs, and keeps a newer cancelled one", () => {
    const [newest, older] = splitCiJobBudgetRuns([cancelledRun(99, 420), ...A.drop(dailyRuns(20), 7)]);

    expect(idsOf(newest)).toEqual([99, ...A.range(7, 15)]);
    expect(idsOf(older)).toEqual([16, 17, 18, 19]);
  });

  it("has every time once each job of the last three days was green nine times", () => {
    const plan = A.makeBy(8, () => runJobs([job("Plan", 5)]));
    const ninth = runJobs([job("Plan", 5)], 6);
    const skipped = runJobs([job("Plan", 5), job("Deploy", 0, { conclusion: "skipped" })]);

    expect(hasEveryCiJobBudgetTime(plan)).toBe(false);
    expect(hasEveryCiJobBudgetTime([...plan, ninth])).toBe(true);
    expect(hasEveryCiJobBudgetTime([skipped, ...plan])).toBe(false);
    expect(hasEveryCiJobBudgetTime([...plan, ninth, runJobs([job("Renamed", 5)], 6)])).toBe(true);
  });
});

describe("ci job budget report", () => {
  it("fails a job on its median and never on one slow run", () => {
    const over = CI_JOB_BUDGET_SECONDS + 1;

    expect(
      verdictsOf(
        check([
          [job("Docgen", over), job("Lint", 900)],
          [job("Docgen", over), job("Lint", CI_JOB_BUDGET_SECONDS)],
          [job("Docgen", 10), job("Lint", CI_JOB_BUDGET_SECONDS)],
        ])
      )
    ).toEqual([
      { job: "Docgen", medianSeconds: over, samples: 3, slowestSeconds: over, verdict: "over-budget" },
      {
        job: "Lint",
        medianSeconds: CI_JOB_BUDGET_SECONDS,
        samples: 3,
        slowestSeconds: 900,
        verdict: "within-budget",
      },
    ]);
  });

  it("takes the mean of the two middle times when their number is even", () => {
    const times = [200, 239, 300, 400];

    expect(verdictsOf(check(A.map(times, (seconds) => [job("Docgen", seconds)])))).toEqual([
      { job: "Docgen", medianSeconds: 269.5, samples: 4, slowestSeconds: 400, verdict: "over-budget" },
    ]);
  });

  it("measures each job on its own nine newest green times", () => {
    const quick = A.makeBy(9, () => [job("Docgen", 20)]);
    const slow = A.makeBy(20, () => [job("Docgen", 900), job("Deploy", 300)]);

    expect(A.map(verdictsOf(check([...quick, ...slow])), (row) => [row.job, row.medianSeconds, row.samples])).toEqual([
      ["Deploy", 300, 9],
      ["Docgen", 20, 9],
    ]);
  });

  it.each(["cancelled", "timed_out"])(
    "counts a job that ended as %s after five minutes with the time it ran",
    (conclusion) => {
      const killed = killedJob("Docgen", 421, { conclusion });

      expect(
        verdictsOf(check([[killed], [job("Docgen", 200)], [killed], [killedJob("Docgen", 299, { conclusion })]]))
      ).toEqual([{ job: "Docgen", medianSeconds: 421, samples: 3, slowestSeconds: 421, verdict: "over-budget" }]);
    }
  );

  it("measures only the jobs a kill limit cut off in a cancelled run", () => {
    const jobs = [
      killedJob("Docgen", 421),
      job("Lint", 60),
      killedJob("Superseded", 299),
      killedJob("Never started", 458, { runner_name: "" }),
      killedJob("Without a runner", 458, { runner_name: null }),
    ];
    const measuredIn = (conclusion: string) =>
      A.map(verdictsOf(sampleOf([runJobs(jobs, 0, conclusion)])), ({ job, medianSeconds }) => [job, medianSeconds]);

    expect(measuredIn("cancelled")).toEqual([["Docgen", 421]]);
    expect(measuredIn("failure")).toEqual([
      ["Docgen", 421],
      ["Lint", 60],
    ]);
  });

  it("names a job that failed and was never green", () => {
    const skipped = job("Skipped", 0, { conclusion: "skipped" });
    const failed = job("Docgen", 420, { conclusion: "failure" });
    const report = ciJobBudgetReport([
      check([
        [job("Lint", 60), skipped, failed],
        [job("Lint", 60, { conclusion: "failure" }), failed],
      ]),
    ]);

    expect(report.neverGreen).toEqual(["Check / Docgen (main)"]);
    expect(renderCiJobBudgetSummary(report)).toContain(
      "## Not measured: jobs that failed and were never green\n\n- Check / Docgen (main)\n"
    );
  });

  it("measures green jobs with both times only", () => {
    expect(
      verdictsOf(
        check([
          [job("Docgen", 900, { conclusion: "failure" }), job("Skipped", 0, { conclusion: "skipped" })],
          [job("Docgen", 900, { completed_at: null })],
          [job("Docgen", 20)],
        ])
      )
    ).toEqual([{ job: "Docgen", medianSeconds: 20, samples: 1, slowestSeconds: 20, verdict: "too-few-runs" }]);
  });

  it("judges a slow job that newer runs left out until no run lists it for three days", () => {
    const narrow = A.makeBy(5, () => runJobs([job("Lint", 30)]));
    const verdictsAfter = (days: number) =>
      A.map(
        verdictsOf(sampleOf([...narrow, ...A.makeBy(3, () => runJobs([job("Shard", 900)], days))])),
        ({ job, verdict }) => [job, verdict]
      );

    expect(verdictsAfter(3)).toEqual([
      ["Shard", "over-budget"],
      ["Lint", "within-budget"],
    ]);
    expect(verdictsAfter(4)).toEqual([
      ["Shard", "unlisted"],
      ["Lint", "within-budget"],
    ]);
  });

  it("still judges a weekly workflow whose newest run is days old", () => {
    const weekly = A.map([6, 13, 20], (daysAgo) => runJobs([job("Mirror", 300)], daysAgo));

    expect(A.map(verdictsOf(sampleOf(weekly)), ({ verdict }) => verdict)).toEqual(["over-budget"]);
  });

  it.each([
    { listed: [], title: "lists no job" },
    { listed: [killedJob("Mirror", 300), job("Plan", 5)], title: "holds the killed job" },
    { listed: [killedJob("Mirror", 40), job("Plan", 5)], title: "was stopped early" },
  ])("still judges a weekly workflow whose newest run was cancelled and $title", ({ listed }) => {
    const weekly = A.map([7, 14, 21], (daysAgo) => runJobs([job("Mirror", 300)], daysAgo));

    expect(
      A.map(verdictsOf(sampleOf([runJobs(listed, 0, "cancelled"), ...weekly])), ({ job, verdict }) => [job, verdict])
    ).toEqual([["Mirror", "over-budget"]]);
  });

  it("still judges a job that failed in the three newest runs", () => {
    const failing = [job("Docgen", 5, { conclusion: "failure" })];
    const slow = [job("Docgen", 900)];

    expect(A.map(verdictsOf(check([failing, failing, failing, slow, slow, slow])), ({ verdict }) => verdict)).toEqual([
      "over-budget",
    ]);
  });
});

describe("ci job budget summary", () => {
  it("lists every measured job under its verdict and names the workflows without a measured job", () => {
    const slow = job("Test | Unit", 565);
    const quick = job("Lint", 65.4);
    const report = ciJobBudgetReport([
      sampleOf([
        runJobs([slow, quick]),
        runJobs([slow, quick]),
        runJobs([slow, quick, job("New", 4)]),
        runJobs([job("Old", 250)], 4),
      ]),
      CiJobBudgetSample.make({ population: "main", runs: [], workflow: "Heavy" }),
      CiJobBudgetSample.make({ population: "pull-request", runs: [], workflow: "Heavy" }),
    ]);

    expect(renderCiJobBudgetSummary(report)).toMatchInlineSnapshot(`
      "# CI job budget: 1 over 4m 0s

      Median runner time of the 9 newest first attempts of each job that were green, or cut off after 5m 0s or more. Queue time is not counted.

      ## Over budget

      | Workflow | Job | Runs of | Median | Slowest | Samples |
      | --- | --- | --- | ---: | ---: | ---: |
      | Check | Test \\| Unit | main | 9m 25s | 9m 25s | 3 |

      ## Within budget

      | Workflow | Job | Runs of | Median | Slowest | Samples |
      | --- | --- | --- | ---: | ---: | ---: |
      | Check | Lint | main | 1m 5s | 1m 5s | 3 |

      ## Not judged: fewer than 3 measured runs

      | Workflow | Job | Runs of | Median | Slowest | Samples |
      | --- | --- | --- | ---: | ---: | ---: |
      | Check | New | main | 4s | 4s | 1 |

      ## Not judged: in no run of the workflow's last 3 days

      | Workflow | Job | Runs of | Median | Slowest | Samples |
      | --- | --- | --- | ---: | ---: | ---: |
      | Check | Old | main | 4m 10s | 4m 10s | 1 |

      ## Not measured: workflows without a measured job

      - Heavy
      "
    `);
  });

  it("says so when no job is over the budget", () => {
    const report = ciJobBudgetReport([check([[job("Lint", 60)], [job("Lint", 60)], [job("Lint", 60)]])]);

    expect(ciJobsOverBudget(report)).toEqual([]);
    expect(renderCiJobBudgetSummary(report)).toContain("# CI job budget: no job is over 4m 0s");
    expect(renderCiJobBudgetSummary(report)).not.toContain("## Over budget");
    expect(renderCiJobBudgetSummary(report)).not.toContain("## Not measured");
  });
});

describe("ci job budget measurement", () => {
  it.layer(MeasureLayer, { timeout: "30 seconds" })((it) => {
    it.effect("reads the first attempts of workflows with a file and of the ones GitHub runs itself", () =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        const { rows } = yield* measureWith(
          answersWith({
            runs: (endpoint) =>
              listingOf(
                Str.includes("branch=main")(endpoint) ? [run(41), run(42), run(43)] : [pullRequestRun(51, "feature")]
              ),
          }),
          endpoints
        );

        expect(A.map(rows, (row) => [row.workflow, row.population, row.verdict])).toEqual([
          ["Check", "main", "within-budget"],
          ["Check", "pull-request", "too-few-runs"],
          ["Dependabot Updates", "main", "within-budget"],
          ["Dependabot Updates", "pull-request", "too-few-runs"],
        ]);
        expect(endpoints).toContain(
          "repos/{owner}/{repo}/actions/workflows/1/runs?status=completed&created=%3E%3D2026-11-24&branch=main&per_page=100&page=1"
        );
        expect(A.some(endpoints, Str.includes("/workflows/2/"))).toBe(false);
        expect(A.some(endpoints, Str.includes("/actions/runs/41/attempts/1/jobs"))).toBe(true);
        expect(A.some(endpoints, Str.includes("page=2"))).toBe(false);
      })
    );

    it.effect("reads to the end of a listing while cancelled runs hide the finished ones", () =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        const { rows } = yield* measureWith(
          answersWith({
            runs: hiddenByCancelledRuns(1000, (page) =>
              page === 10 ? A.append(A.drop(CANCELLED_PAGE, 1), run(700)) : CANCELLED_PAGE
            ),
          }),
          endpoints
        );

        expect(A.map(rows, (row) => row.samples)).toEqual([1]);
        expect(A.filter(endpoints, Str.includes("/workflows/1/runs?")).length).toBe(11);
        expect(A.filter(endpoints, Str.includes("/actions/runs/")).length).toBe(1);
      })
    );

    it.effect("fails a nightly job that its kill limit ends every time", () =>
      Effect.gen(function* () {
        const { rows } = yield* measureWith(
          answersWith({
            jobs: () => ({ jobs: [killedJob("Sweep", 425), job("Plan", 5)], total_count: 2 }),
            runs: (endpoint) =>
              listingOf(
                isCheckOnMain(endpoint) ? A.makeBy(3, (id) => cancelledRun(id, 430, { event: "schedule" })) : []
              ),
          })
        );

        expect(A.map(rows, (row) => [row.job, row.samples, row.verdict])).toEqual([["Sweep", 3, "over-budget"]]);
      })
    );

    it.effect.each([
      { conclusion: "cancelled", measured: [], title: "leaves out the quick green jobs of a cancelled first attempt" },
      { conclusion: "failure", measured: [["Docgen", 3]], title: "measures the green jobs of a failed first attempt" },
    ])("$title when a rerun turned the run green", ({ conclusion, measured }) =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        const rerun = (id: number) => run(id, { run_attempt: 2 });
        const report = yield* measureWith(
          answersWith({
            firstAttempts: () => run(41, { conclusion }),
            runs: (endpoint) => listingOf(isCheckOnMain(endpoint) ? [rerun(43), rerun(42), rerun(41)] : []),
          }),
          endpoints
        );

        expect(A.map(report.rows, (row) => [row.job, row.samples])).toEqual(measured);
        expect(A.map(A.filter(endpoints, Str.endsWith("/attempts/1")), Str.slice(-13))).toEqual([
          "43/attempts/1",
          "42/attempts/1",
          "41/attempts/1",
        ]);
      })
    );

    it.effect("stops reading a longer listing once it holds 36 finished runs", () =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        yield* measureWith(
          answersWith({
            runs: hiddenByCancelledRuns(5000, (page) =>
              page === 2 ? A.makeBy(100, (id) => run(700 + id)) : CANCELLED_PAGE
            ),
          }),
          endpoints
        );

        expect(A.filter(endpoints, Str.includes("/workflows/1/runs?")).length).toBe(3);
      })
    );

    it.effect("measures the newest runs of every conclusion when skipped ones fill all GitHub serves", () =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        const { rows } = yield* measureWith(
          answersWith({
            jobs: (endpoint) => ({
              jobs: [Str.includes("/actions/runs/30/")(endpoint) ? killedJob("Rerun", 425) : job("Rerun", 250)],
              total_count: 1,
            }),
            runs: hiddenBySkippedRuns({
              cancelled: [cancelledRun(30, 430, { created_at: daysBeforeNow(1) })],
              failure: [run(20, { conclusion: "failure", created_at: daysBeforeNow(2) })],
              success: A.makeBy(40, (index) => run(100 + index, { created_at: daysBeforeNow(index) })),
            }),
          }),
          endpoints
        );

        expect(A.map(rows, (row) => [row.job, row.samples, row.slowestSeconds, row.verdict])).toEqual([
          ["Rerun", 9, 425, "over-budget"],
        ]);
        expect(A.filter(endpoints, Str.includes("/actions/runs/20/")).length).toBe(1);
        expect(A.filter(endpoints, Str.includes("/actions/runs/139/")).length).toBe(0);
      })
    );

    it.effect("names a workflow whose runs were all skipped and does not fail on it", () =>
      Effect.gen(function* () {
        const report = yield* measureWith(answersWith({ runs: hiddenBySkippedRuns({}) }));

        expect(report.unmeasured).toEqual(["Check", "Dependabot Updates"]);
      })
    );

    it.effect.each([
      { conclusion: "skipped", reads: 12, title: "every chosen run while a job has fewer than nine green times" },
      { conclusion: "success", reads: 9, title: "nine runs when they hold nine green times of every job" },
    ])("reads $title", ({ conclusion, reads }) =>
      Effect.gen(function* () {
        const endpoints: Array<string> = [];
        yield* measureWith(
          answersWith({
            jobs: () => ({ jobs: [job("Plan", 5), job("Deploy", 6, { conclusion })], total_count: 2 }),
            runs: (endpoint) => listingOf(isCheckOnMain(endpoint) ? dailyRuns(12) : []),
          }),
          endpoints
        );

        expect(A.filter(endpoints, Str.includes("/actions/runs/")).length).toBe(reads);
      })
    );

    it.effect("judges a slow job that nine newer runs of the same days do not list", () =>
      Effect.gen(function* () {
        const production = A.makeBy(9, (id) => run(100 + id));
        const staging = A.makeBy(3, (id) => run(200 + id, { created_at: daysBeforeNow(2) }));
        const { rows } = yield* measureWith(
          answersWith({
            jobs: (endpoint) => ({
              jobs: [Str.includes("/actions/runs/20")(endpoint) ? job("Staging", 900) : job("Production", 60)],
              total_count: 1,
            }),
            runs: (endpoint) => listingOf(isCheckOnMain(endpoint) ? [...production, ...staging] : []),
          })
        );

        expect(A.map(rows, (row) => [row.job, row.samples, row.verdict])).toEqual([
          ["Staging", 3, "over-budget"],
          ["Production", 9, "within-budget"],
        ]);
      })
    );

    it.effect.each([
      {
        title: "a workflow listing that is cut short",
        answers: { workflows: { total_count: 101, workflows: [CHECK_WORKFLOW] } },
        message: "The workflow listing holds 1 of 101 workflows.",
      },
      {
        title: "a workflow listing it cannot decode",
        answers: { workflows: {} },
        message: "Failed to read the workflow listing.",
      },
      {
        title: "a run listing GitHub did not answer",
        answers: { runs: () => undefined },
        message: "Failed to read the runs of Check.",
      },
      {
        title: "a job page GitHub did not answer",
        answers: { jobs: () => undefined, runs: () => listingOf([run(41)]) },
        message: "Failed to read the jobs of run 41: GitHub did not answer",
      },
      {
        title: "a rerun whose first attempt GitHub did not answer",
        answers: { runs: () => listingOf([run(41, { run_attempt: 2 })]) },
        message: "Failed to read the first attempt of run 41.",
      },
      {
        title: "a run listing with too few finished runs in the part GitHub serves",
        answers: {
          runs: hiddenByCancelledRuns(1001, (page) =>
            page === 1 ? A.append(A.drop(CANCELLED_PAGE, 1), run(700)) : CANCELLED_PAGE
          ),
        },
        message:
          "GitHub serves only the newest 1000 of 1001 runs of Check (main) that ended as success, and the check needs older ones.",
      },
    ])("fails on $title", ({ answers, message }) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(measureWith(answersWith(answers)));

        expect(error.message).toContain(message);
      })
    );
  });
});

const ghAuthToken = ScriptedSpawner.make((command, args) =>
  A.join([command, ...args], " ") === "gh auth token"
    ? { stdout: "ghs_fixture\n" }
    : { exit: 1, stderr: "the job budget spawns only gh auth token" }
);

const CommandLayer = Layer.mergeAll(NodeServices.layer, TestConsole.layer);

const runJobBudget = (seconds: number, environment: Readonly<Record<string, string>> = {}) =>
  Command.runWith(ciJobBudgetCommand, { version: "0.0.0" })([]).pipe(
    Effect.provideService(
      GithubTransportFetch,
      O.some(
        githubFetch((call) =>
          answerFor(
            answersWith({
              jobs: () => ({ jobs: [job("Docgen", seconds)], total_count: 1 }),
              runs: (path) => listingOf(Str.includes("branch=main")(path) ? [run(41), run(42), run(43)] : []),
              workflows: { total_count: 1, workflows: [GITHUB_WORKFLOW] },
            }),
            call.path
          )
        ).fetch
      )
    ),
    provideSpawner(ghAuthToken),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ GH_REPO: "beep-effect/beep-effect", ...environment })
    )
  );

describe("ci job-budget command", () => {
  it.layer(CommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("writes the summary to the step summary file of a hosted run", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped();
        const summaryPath = path.join(directory, "summary.md");
        yield* runJobBudget(CI_JOB_BUDGET_SECONDS, { GITHUB_STEP_SUMMARY: summaryPath });

        const summary = yield* fs.readFileString(summaryPath);

        expect(summary).toContain("# CI job budget: no job is over 4m 0s");
      })
    );
  });

  it.layer(CommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("passes and prints the summary when every job fits", () =>
      Effect.gen(function* () {
        yield* runJobBudget(CI_JOB_BUDGET_SECONDS);
        const lines = yield* TestConsole.logLines;
        const output = A.join(A.map(lines, String), "\n");

        expect(output).toContain("| Dependabot Updates | Docgen | main | 4m 0s | 4m 0s | 3 |");
      })
    );
  });

  it.layer(CommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("fails and names each job over the budget", () =>
      Effect.gen(function* () {
        yield* Effect.flip(runJobBudget(CI_JOB_BUDGET_SECONDS + 1));
        const lines = yield* TestConsole.errorLines;
        const errors = A.join(A.map(lines, String), "\n");

        expect(errors).toContain("[ci] 1 over the four-minute budget: Dependabot Updates / Docgen (main) 4m 1s");
      })
    );
  });
});
