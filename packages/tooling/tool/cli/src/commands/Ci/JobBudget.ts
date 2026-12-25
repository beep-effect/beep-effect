/**
 * The job time budget: which runs count, the median of each job and the summary.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { formatDuration } from "@beep/gate-report/Format";
import { nearestRank } from "@beep/repo-cli-kit/stats/NearestRank";
import * as A from "effect/Array";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";
import {
  CI_JOB_BUDGET_SECONDS,
  CiJobBudgetPopulation,
  CiJobBudgetReport,
  CiJobBudgetRow,
  CiJobBudgetVerdict,
} from "./JobBudget.schemas.ts";
import { ciMedianOf, ciTimestampSpanSeconds } from "./LaneTimings.ts";
import type { CiJobBudgetRun, CiJobBudgetRunJobs, CiJobBudgetSample } from "./JobBudget.schemas.ts";
import type { CiWorkflowJob } from "./LaneTimings.ts";

const MEASURED_RUNS = 9;
const FEWEST_SAMPLES = 3;
const MOST_RUNS = 36;
const LISTED_DAYS = 3;
const SECONDS_PER_DAY = 86_400;
const FINISHED_CONCLUSIONS = HashSet.make("success", "failure", "timed_out");
const FAILED_CONCLUSIONS = HashSet.make("failure", "timed_out");
const PULL_REQUEST_EVENT = "pull_request";

const isSamePullRequestBranch = (left: CiJobBudgetRun, right: CiJobBudgetRun): boolean =>
  left.head_branch === right.head_branch &&
  O.exists(
    O.product(O.fromNullOr(left.head_repository), O.fromNullOr(right.head_repository)),
    ([leftRepository, rightRepository]) => leftRepository.id === rightRepository.id
  );

const isMeasurable =
  (population: CiJobBudgetPopulation) =>
  (run: CiJobBudgetRun): boolean =>
    CiJobBudgetPopulation.is["pull-request"](population) === (run.event === PULL_REQUEST_EVENT) &&
    O.exists(O.fromNullOr(run.conclusion), (conclusion) => HashSet.has(FINISHED_CONCLUSIONS, conclusion));

/**
 * Choose the runs the check may measure from a listing that starts with the newest run.
 *
 * **Details**
 *
 * A cancelled run is left out because only its fast jobs finished. A pull
 * request counts with its newest run alone, so one slow branch cannot decide a
 * median. Branches of the same name in two forks count apart.
 *
 * **Example** (Leave a cancelled run out)
 *
 * ```ts
 * import { CiJobBudgetRun, ciJobBudgetRuns } from "@beep/repo-cli/commands/Ci"
 *
 * const run = CiJobBudgetRun.make({
 *   conclusion: "cancelled",
 *   created_at: "2026-12-24T10:37:00Z",
 *   event: "push",
 *   head_branch: "main",
 *   head_repository: { id: 7 },
 *   id: 42,
 * })
 * console.log(ciJobBudgetRuns([run], "main").length) // 0
 * ```
 *
 * @param runs - Completed runs, newest first.
 * @param population - The population to choose from.
 * @returns At most 36 runs, newest first.
 * @category use-cases
 * @since 0.0.0
 */
export const ciJobBudgetRuns: {
  (population: CiJobBudgetPopulation): (runs: ReadonlyArray<CiJobBudgetRun>) => ReadonlyArray<CiJobBudgetRun>;
  (runs: ReadonlyArray<CiJobBudgetRun>, population: CiJobBudgetPopulation): ReadonlyArray<CiJobBudgetRun>;
} = dual(
  2,
  (runs: ReadonlyArray<CiJobBudgetRun>, population: CiJobBudgetPopulation): ReadonlyArray<CiJobBudgetRun> =>
    pipe(
      A.filter(runs, isMeasurable(population)),
      CiJobBudgetPopulation.is["pull-request"](population) ? A.dedupeWith(isSamePullRequestBranch) : A.fromIterable,
      A.take(MOST_RUNS)
    )
);

/**
 * Whether a listing already holds every run the check may measure.
 *
 * **Example** (Ask for more runs)
 *
 * ```ts
 * import { hasEveryCiJobBudgetRun } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(hasEveryCiJobBudgetRun([])) // false
 * ```
 *
 * @param measured - The runs {@link ciJobBudgetRuns} chose.
 * @returns Whether another page of the listing could not change the choice.
 * @category predicates
 * @since 0.0.0
 */
export const hasEveryCiJobBudgetRun = (measured: ReadonlyArray<CiJobBudgetRun>): boolean =>
  A.length(measured) === MOST_RUNS;

const lastDaysOf = <Run extends Pick<CiJobBudgetRun, "created_at">>(runs: ReadonlyArray<Run>): ReadonlyArray<Run> =>
  A.filter(runs, (run) =>
    O.exists(
      O.flatMap(A.head(runs), (newest) => ciTimestampSpanSeconds(run.created_at, newest.created_at)),
      (seconds) => seconds <= LISTED_DAYS * SECONDS_PER_DAY
    )
  );

/**
 * Split the chosen runs into those the check always reads and those it reads
 * only while a job still lacks green times.
 *
 * **Example** (Split a short listing)
 *
 * ```ts
 * import { splitCiJobBudgetRuns } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(splitCiJobBudgetRuns([])) // [[], []]
 * ```
 *
 * @param measured - The runs {@link ciJobBudgetRuns} chose.
 * @returns The runs of the last three days, or the nine newest when those are fewer, then the older ones.
 * @category use-cases
 * @since 0.0.0
 */
export const splitCiJobBudgetRuns = (
  measured: ReadonlyArray<CiJobBudgetRun>
): [newest: ReadonlyArray<CiJobBudgetRun>, older: ReadonlyArray<CiJobBudgetRun>] =>
  A.splitAt(measured, Math.max(MEASURED_RUNS, A.length(lastDaysOf(measured))));

const greenSeconds = (job: CiWorkflowJob): O.Option<number> =>
  job.conclusion === "success" ? ciTimestampSpanSeconds(job.started_at, job.completed_at) : O.none();

const jobsOf = (runs: ReadonlyArray<CiJobBudgetRunJobs>): ReadonlyArray<CiWorkflowJob> =>
  A.flatMap(runs, ({ jobs }) => jobs);

const namesOf = (jobs: ReadonlyArray<CiWorkflowJob>): ReadonlyArray<string> => A.dedupe(A.map(jobs, (job) => job.name));

const secondsOf = (jobs: ReadonlyArray<CiWorkflowJob>, name: string): ReadonlyArray<number> =>
  pipe(
    A.filter(jobs, (job) => job.name === name),
    A.map(greenSeconds),
    A.getSomes,
    A.take(MEASURED_RUNS)
  );

const listedNames = (runs: ReadonlyArray<CiJobBudgetRunJobs>): ReadonlyArray<string> =>
  namesOf(jobsOf(lastDaysOf(runs)));

/**
 * Whether these runs hold nine green times of every job the check may judge.
 *
 * **Example** (Read runs without jobs)
 *
 * ```ts
 * import { hasEveryCiJobBudgetTime } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(hasEveryCiJobBudgetTime([])) // true
 * ```
 *
 * @param runs - The jobs of the newest runs, with every run of the last three days among them.
 * @returns Whether an older run could not change a verdict.
 * @category predicates
 * @since 0.0.0
 */
export const hasEveryCiJobBudgetTime = (runs: ReadonlyArray<CiJobBudgetRunJobs>): boolean => {
  const jobs = jobsOf(runs);
  return A.every(listedNames(runs), (name) => A.length(secondsOf(jobs, name)) === MEASURED_RUNS);
};

const verdictFor = (samples: number, medianSeconds: number, isListed: boolean): CiJobBudgetVerdict =>
  !isListed
    ? CiJobBudgetVerdict.Enum.unlisted
    : samples < FEWEST_SAMPLES
      ? CiJobBudgetVerdict.Enum["too-few-runs"]
      : medianSeconds > CI_JOB_BUDGET_SECONDS
        ? CiJobBudgetVerdict.Enum["over-budget"]
        : CiJobBudgetVerdict.Enum["within-budget"];

const rowsOf = (sample: CiJobBudgetSample): ReadonlyArray<CiJobBudgetRow> => {
  const jobs = jobsOf(sample.runs);
  const listed = HashSet.fromIterable(listedNames(sample.runs));
  return A.getSomes(
    A.map(namesOf(jobs), (name) => {
      const seconds = secondsOf(jobs, name);
      return O.zipWith(ciMedianOf(seconds), nearestRank(seconds, 1), (medianSeconds, slowestSeconds) =>
        CiJobBudgetRow.make({
          job: name,
          medianSeconds,
          population: sample.population,
          samples: A.length(seconds),
          slowestSeconds,
          verdict: verdictFor(A.length(seconds), medianSeconds, HashSet.has(listed, name)),
          workflow: sample.workflow,
        })
      );
    })
  );
};

const neverGreenOf = (sample: CiJobBudgetSample): ReadonlyArray<string> => {
  const jobs = jobsOf(sample.runs);
  return pipe(
    A.filter(jobs, (job) => O.exists(O.fromNullOr(job.conclusion), (value) => HashSet.has(FAILED_CONCLUSIONS, value))),
    namesOf,
    A.filter((name) => A.isReadonlyArrayEmpty(secondsOf(jobs, name))),
    A.map((name) => `${sample.workflow} / ${name} (${sample.population})`)
  );
};

const slowestFirst = Order.combineAll([
  Order.flip(Order.mapInput(Order.Number, (row: CiJobBudgetRow) => row.medianSeconds)),
  Order.mapInput(Order.String, (row: CiJobBudgetRow) => `${row.workflow}/${row.job}/${row.population}`),
]);

/**
 * Measure every job of the sampled runs and judge it against the budget.
 *
 * **Details**
 *
 * Only green jobs count, the nine newest of each. A job is judged from three
 * green samples on, and only while a run of the workflow's last three days
 * lists it. Those days count back from its newest run, so a weekly workflow
 * stays judged between its runs.
 *
 * **Example** (Name a workflow without runs)
 *
 * ```ts
 * import { CiJobBudgetSample, ciJobBudgetReport } from "@beep/repo-cli/commands/Ci"
 *
 * const report = ciJobBudgetReport([CiJobBudgetSample.make({ population: "main", runs: [], workflow: "Heavy" })])
 * console.log(report.unmeasured) // ["Heavy"]
 * ```
 *
 * @param samples - The jobs of every workflow and population.
 * @returns The rows, slowest median first, and the jobs and workflows without a green time.
 * @category use-cases
 * @since 0.0.0
 */
export const ciJobBudgetReport = (samples: ReadonlyArray<CiJobBudgetSample>): CiJobBudgetReport => {
  const rows = A.sort(A.flatMap(samples, rowsOf), slowestFirst);
  const measured = HashSet.fromIterable(A.map(rows, (row) => row.workflow));
  return CiJobBudgetReport.make({
    neverGreen: A.flatMap(samples, neverGreenOf),
    rows,
    unmeasured: A.filter(
      A.dedupe(A.map(samples, (sample) => sample.workflow)),
      (workflow) => !HashSet.has(measured, workflow)
    ),
  });
};

const rowsWith = (report: CiJobBudgetReport, verdict: CiJobBudgetVerdict): ReadonlyArray<CiJobBudgetRow> =>
  A.filter(report.rows, (row) => row.verdict === verdict);

/**
 * The jobs whose median is over the budget.
 *
 * **Example** (Pass an empty report)
 *
 * ```ts
 * import { CiJobBudgetReport, ciJobsOverBudget } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciJobsOverBudget(CiJobBudgetReport.make({ neverGreen: [], rows: [], unmeasured: [] })).length) // 0
 * ```
 *
 * @param report - The measured jobs.
 * @returns The rows over budget, slowest first.
 * @category use-cases
 * @since 0.0.0
 */
export const ciJobsOverBudget = (report: CiJobBudgetReport): ReadonlyArray<CiJobBudgetRow> =>
  rowsWith(report, CiJobBudgetVerdict.Enum["over-budget"]);

const durationOf = (seconds: number): string => formatDuration(seconds * 1000);

/**
 * One job over budget as the error line names it.
 *
 * **Example** (Name a slow job)
 *
 * ```ts
 * import { CiJobBudgetRow, renderCiJobOverBudget } from "@beep/repo-cli/commands/Ci"
 *
 * const row = CiJobBudgetRow.make({
 *   job: "Docgen",
 *   medianSeconds: 260,
 *   population: "main",
 *   samples: 9,
 *   slowestSeconds: 301,
 *   verdict: "over-budget",
 *   workflow: "Check",
 * })
 * console.log(renderCiJobOverBudget(row)) // "Check / Docgen (main) 4m 20s"
 * ```
 *
 * @param row - The job to name.
 * @returns The workflow, job, population and median.
 * @category formatting
 * @since 0.0.0
 */
export const renderCiJobOverBudget = (row: CiJobBudgetRow): string =>
  `${row.workflow} / ${row.job} (${row.population}) ${durationOf(row.medianSeconds)}`;

const tableCell = Str.replaceAll("|", "\\|");

const tableOf = (rows: ReadonlyArray<CiJobBudgetRow>): ReadonlyArray<string> => [
  "| Workflow | Job | Runs of | Median | Slowest | Samples |",
  "| --- | --- | --- | ---: | ---: | ---: |",
  ...A.map(
    rows,
    (row) =>
      `| ${tableCell(row.workflow)} | ${tableCell(row.job)} | ${row.population} | ${durationOf(row.medianSeconds)} | ${durationOf(row.slowestSeconds)} | ${row.samples} |`
  ),
];

const sectionOf = (title: string, rows: ReadonlyArray<CiJobBudgetRow>): ReadonlyArray<string> =>
  A.match(rows, {
    onEmpty: () => A.empty<string>(),
    onNonEmpty: (present) => ["", `## ${title}`, "", ...tableOf(present)],
  });

const listOf = (title: string, names: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.match(names, {
    onEmpty: () => A.empty<string>(),
    onNonEmpty: (present) => ["", `## ${title}`, "", ...A.map(present, (name) => `- ${name}`)],
  });

/**
 * Render the step summary: every measured job, the ones over budget first.
 *
 * **Example** (Render an empty report)
 *
 * ```ts
 * import { CiJobBudgetReport, renderCiJobBudgetSummary } from "@beep/repo-cli/commands/Ci"
 * import * as Str from "effect/String"
 *
 * const summary = renderCiJobBudgetSummary(CiJobBudgetReport.make({ neverGreen: [], rows: [], unmeasured: [] }))
 * console.log(Str.startsWith("# CI job budget: no job is over 4m 0s")(summary)) // true
 * ```
 *
 * @param report - The measured jobs.
 * @returns The Markdown.
 * @category formatting
 * @since 0.0.0
 */
export const renderCiJobBudgetSummary = (report: CiJobBudgetReport): string => {
  const over = ciJobsOverBudget(report);
  const budget = durationOf(CI_JOB_BUDGET_SECONDS);
  return A.join(
    [
      A.match(over, {
        onEmpty: () => `# CI job budget: no job is over ${budget}`,
        onNonEmpty: (rows) => `# CI job budget: ${A.length(rows)} over ${budget}`,
      }),
      "",
      `Median runner time of green first attempts, from the ${MEASURED_RUNS} newest of each job. Queue time is not counted.`,
      ...sectionOf("Over budget", over),
      ...sectionOf("Within budget", rowsWith(report, CiJobBudgetVerdict.Enum["within-budget"])),
      ...sectionOf(
        `Not judged: fewer than ${FEWEST_SAMPLES} green runs`,
        rowsWith(report, CiJobBudgetVerdict.Enum["too-few-runs"])
      ),
      ...sectionOf(
        `Not judged: in no run of the workflow's last ${LISTED_DAYS} days`,
        rowsWith(report, CiJobBudgetVerdict.Enum.unlisted)
      ),
      ...listOf("Not measured: jobs that failed and were never green", report.neverGreen),
      ...listOf("Not measured: workflows without a green job", report.unmeasured),
      "",
    ],
    "\n"
  );
};
