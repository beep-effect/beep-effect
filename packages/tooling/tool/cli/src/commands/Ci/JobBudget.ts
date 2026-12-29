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
import {
  CI_RECOGNIZED_KILL_LIMIT_SECONDS,
  ciMedianOf,
  ciRanToAKillLimit,
  ciTimestampSpanSeconds,
} from "./WorkflowJobs.ts";
import type { CiJobBudgetRun, CiJobBudgetRunJobs, CiJobBudgetSample } from "./JobBudget.schemas.ts";
import type { CiWorkflowJob } from "./WorkflowJobs.ts";

const MEASURED_RUNS = 9;
const FEWEST_SAMPLES = 3;
const MOST_RUNS = 36;
const LISTED_DAYS = 3;
const SECONDS_PER_DAY = 86_400;
const FINISHED_CONCLUSIONS = HashSet.make("success", "failure", "timed_out");
const FAILED_CONCLUSIONS = HashSet.make("failure", "timed_out");
const CUT_OFF_CONCLUSIONS = HashSet.make("cancelled", "timed_out");
const PULL_REQUEST_EVENT = "pull_request";

const concludedAs =
  (conclusions: HashSet.HashSet<string>) =>
  ({ conclusion }: Pick<CiWorkflowJob, "conclusion">): boolean =>
    O.exists(O.fromNullOr(conclusion), (value) => HashSet.has(conclusions, value));

const isFinished = concludedAs(FINISHED_CONCLUSIONS);

const mayHoldCutOffJob = (run: CiJobBudgetRun): boolean =>
  run.conclusion === "cancelled" &&
  run.event !== PULL_REQUEST_EVENT &&
  ciRanToAKillLimit(run.created_at, run.updated_at);

const wasCutOff = (job: CiWorkflowJob): boolean =>
  concludedAs(CUT_OFF_CONCLUSIONS)(job) &&
  O.exists(O.fromNullOr(job.runner_name), Str.isNonEmpty) &&
  ciRanToAKillLimit(job.started_at, job.completed_at);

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
    (isFinished(run) || mayHoldCutOffJob(run));

const lengthThroughFinished = (runs: ReadonlyArray<Pick<CiJobBudgetRun, "conclusion">>, count: number): number =>
  pipe(
    A.scan(runs, 0, (finished, run) => (isFinished(run) ? finished + 1 : finished)),
    A.findFirstIndex((finished) => finished === count),
    O.getOrElse(() => A.length(runs))
  );

/**
 * Choose the runs the check may measure from a listing that starts with the newest run.
 *
 * **Details**
 *
 * GitHub concludes a run as cancelled when a job reached its kill limit and
 * no other job failed. So a cancelled run of five minutes or more is chosen
 * too, but it takes no place among the 36, and {@link ciJobBudgetReport}
 * measures only its cut-off jobs. A cancelled pull request run is left out,
 * because a newer push cancels most of them and a killed job already fails the
 * pull request. A pull request counts
 * with its newest run alone, so one slow branch cannot decide a median.
 * Branches of the same name in two forks count apart.
 *
 * **Example** (Leave out a run that was cancelled early)
 *
 * ```ts import.meta.vitest name="Leave out a run that was cancelled early"
 * import { CiJobBudgetRun, ciJobBudgetRuns } from "@beep/repo-cli/commands/Ci"
 *
 * const run = CiJobBudgetRun.make({
 *   conclusion: "cancelled",
 *   created_at: "2026-12-24T10:37:00Z",
 *   event: "push",
 *   head_branch: "main",
 *   head_repository: { id: 7 },
 *   id: 42,
 *   run_attempt: 1,
 *   updated_at: "2026-12-24T10:38:00Z",
 * })
 * ciJobBudgetRuns([run], "main").length // => 0
 * ```
 *
 * @param runs - Completed runs, newest first.
 * @param population - The population to choose from.
 * @returns The 36 newest finished runs and the cancelled ones between them, newest first.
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
      (measurable) => A.take(measurable, lengthThroughFinished(measurable, MOST_RUNS))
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
  A.length(A.filter(measured, isFinished)) === MOST_RUNS;

const lastDaysOf = <Run extends Pick<CiJobBudgetRun, "conclusion" | "created_at">>(
  runs: ReadonlyArray<Run>
): ReadonlyArray<Run> =>
  O.match(
    O.orElse(A.findFirst(runs, isFinished), () => A.head(runs)),
    {
      onNone: () => A.empty<Run>(),
      onSome: (newestFinished) =>
        A.filter(
          runs,
          (run) =>
            !O.exists(
              ciTimestampSpanSeconds(run.created_at, newestFinished.created_at),
              (seconds) => seconds > LISTED_DAYS * SECONDS_PER_DAY
            )
        ),
    }
  );

/**
 * Split the chosen runs into those the check always reads and those it reads
 * only while a job still lacks measured times.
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
 * @returns The runs of the last three days, or up to the ninth finished one when those are fewer, then the older ones.
 * @category use-cases
 * @since 0.0.0
 */
export const splitCiJobBudgetRuns = (
  measured: ReadonlyArray<CiJobBudgetRun>
): [newest: ReadonlyArray<CiJobBudgetRun>, older: ReadonlyArray<CiJobBudgetRun>] =>
  A.splitAt(measured, Math.max(lengthThroughFinished(measured, MEASURED_RUNS), A.length(lastDaysOf(measured))));

const isMeasuredIn =
  (run: CiJobBudgetRunJobs) =>
  (job: CiWorkflowJob): boolean =>
    (job.conclusion === "success" && isFinished(run)) || wasCutOff(job);

const measuredJobsOf = (runs: ReadonlyArray<CiJobBudgetRunJobs>): ReadonlyArray<CiWorkflowJob> =>
  A.flatMap(runs, (run) => A.filter(run.jobs, isMeasuredIn(run)));

const jobsOf = (runs: ReadonlyArray<CiJobBudgetRunJobs>): ReadonlyArray<CiWorkflowJob> =>
  A.flatMap(runs, ({ jobs }) => jobs);

const namesOf = (jobs: ReadonlyArray<CiWorkflowJob>): ReadonlyArray<string> => A.dedupe(A.map(jobs, (job) => job.name));

const secondsOf = (measured: ReadonlyArray<CiWorkflowJob>, name: string): ReadonlyArray<number> =>
  pipe(
    A.filter(measured, (job) => job.name === name),
    A.map((job) => ciTimestampSpanSeconds(job.started_at, job.completed_at)),
    A.getSomes,
    A.take(MEASURED_RUNS)
  );

const listedNames = (runs: ReadonlyArray<CiJobBudgetRunJobs>): ReadonlyArray<string> =>
  namesOf(jobsOf(lastDaysOf(runs)));

/**
 * Whether these runs hold nine measured times of every job the check may judge.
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
  const measured = measuredJobsOf(runs);
  return A.every(listedNames(runs), (name) => A.length(secondsOf(measured, name)) === MEASURED_RUNS);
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
  const measured = measuredJobsOf(sample.runs);
  const listed = HashSet.fromIterable(listedNames(sample.runs));
  return A.getSomes(
    A.map(namesOf(measured), (name) => {
      const seconds = secondsOf(measured, name);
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
  const measured = measuredJobsOf(sample.runs);
  return pipe(
    A.filter(jobsOf(sample.runs), concludedAs(FAILED_CONCLUSIONS)),
    namesOf,
    A.filter((name) => A.isReadonlyArrayEmpty(secondsOf(measured, name))),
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
 * Green jobs count, and so do jobs that were cut off after five minutes or
 * more, with the time they had run. Without those a job that is killed every
 * time would never be over the budget. The green jobs of a cancelled run are
 * its fast ones, so of such a run only the cut-off jobs are measured. The nine
 * newest times of each job are read. A job is judged from three times on, and
 * only while a run of the workflow's last three days lists it. Those days count
 * back from its newest finished run, so a weekly workflow stays judged between
 * its runs and after one that was cancelled.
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
 * @returns The rows, slowest median first, and the jobs and workflows without a measured time.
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
 *   job: "Doctest",
 *   medianSeconds: 260,
 *   population: "main",
 *   samples: 9,
 *   slowestSeconds: 301,
 *   verdict: "over-budget",
 *   workflow: "Check",
 * })
 * console.log(renderCiJobOverBudget(row)) // "Check / Doctest (main) 4m 20s"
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
      `Median runner time of the ${MEASURED_RUNS} newest first attempts of each job that were green, or cut off after ${durationOf(CI_RECOGNIZED_KILL_LIMIT_SECONDS)} or more. Queue time is not counted.`,
      ...sectionOf("Over budget", over),
      ...sectionOf("Within budget", rowsWith(report, CiJobBudgetVerdict.Enum["within-budget"])),
      ...sectionOf(
        `Not judged: fewer than ${FEWEST_SAMPLES} measured runs`,
        rowsWith(report, CiJobBudgetVerdict.Enum["too-few-runs"])
      ),
      ...sectionOf(
        `Not judged: in no run of the workflow's last ${LISTED_DAYS} days`,
        rowsWith(report, CiJobBudgetVerdict.Enum.unlisted)
      ),
      ...listOf("Not measured: jobs that failed and were never green", report.neverGreen),
      ...listOf("Not measured: workflows without a measured job", report.unmeasured),
      "",
    ],
    "\n"
  );
};
