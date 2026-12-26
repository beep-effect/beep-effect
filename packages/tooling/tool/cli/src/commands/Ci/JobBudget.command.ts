/**
 * `bun run beep ci job-budget`: fails when a CI job's median runner time is
 * over four minutes.
 *
 * **Details**
 *
 * It reads finished runs of the last 30 days through the GitHub API, and
 * cancelled ones that may hold a killed job, for every workflow whose file is
 * in the checkout and for the ones GitHub runs itself.
 * It only reads. A listing or job page it cannot read in full fails the check,
 * because a partial sample could hide a slow job.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { CiCommandError, reportCiCommandError } from "./Ci.errors.ts";
import { appendStepSummary, CiRunnerOutputsLive } from "./CiRunnerOutputs.ts";
import {
  CiJobBudgetPopulation,
  CiJobBudgetRun,
  CiJobBudgetRunJobs,
  CiJobBudgetRunsPage,
  CiJobBudgetSample,
  CiJobBudgetWorkflowsPage,
} from "./JobBudget.schemas.ts";
import {
  ciJobBudgetReport,
  ciJobBudgetRuns,
  ciJobsOverBudget,
  hasEveryCiJobBudgetRun,
  hasEveryCiJobBudgetTime,
  renderCiJobBudgetSummary,
  renderCiJobOverBudget,
  splitCiJobBudgetRuns,
} from "./JobBudget.ts";
import {
  CiLaneTimingGithubClient,
  collectCiWorkflowRunAttemptJobs,
  makeCiLaneTimingGithubClient,
  withCiGithub,
} from "./LaneTimings.ts";
import type { CiJobBudgetReport, CiJobBudgetWorkflow } from "./JobBudget.schemas.ts";

const WINDOW_DAYS = 30;
const PAGE_SIZE = 100;
const LAST_SERVED_RUN_PAGE = 10;
const READ_CONCURRENCY = 4;
const MEASURABLE_CONCLUSIONS = ["success", "failure", "timed_out", "cancelled"];

const decodeWorkflows = S.decodeUnknownEffect(CiJobBudgetWorkflowsPage);
const decodeRuns = S.decodeUnknownEffect(CiJobBudgetRunsPage);
const decodeRun = S.decodeUnknownEffect(CiJobBudgetRun);

const populationQuery = CiJobBudgetPopulation.match({
  main: () => "branch=main",
  "pull-request": () => "event=pull_request",
});

const newestRunFirst = Order.flip(Order.mapInput(Order.String, (run: CiJobBudgetRun) => run.created_at));

const readWorkflows = Effect.fn("Ci.readJobBudgetWorkflows")(function* (repoRoot: string) {
  const github = yield* CiLaneTimingGithubClient;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const endpoint = `repos/{owner}/{repo}/actions/workflows?per_page=${PAGE_SIZE}`;
  const listing = yield* github
    .getJson(endpoint)
    .pipe(Effect.flatMap(decodeWorkflows), CiCommandError.mapError("Failed to read the workflow listing."));
  if (A.length(listing.workflows) < listing.total_count) {
    return yield* CiCommandError.make({
      message: `The workflow listing holds ${A.length(listing.workflows)} of ${listing.total_count} workflows.`,
    });
  }
  return yield* Effect.filter(listing.workflows, (workflow) =>
    Str.startsWith("dynamic/")(workflow.path)
      ? Effect.succeed(true)
      : fs
          .exists(path.join(repoRoot, workflow.path))
          .pipe(CiCommandError.mapError(`Failed to look for ${workflow.path}.`))
  );
});

const readRuns = Effect.fn("Ci.readJobBudgetRuns")(function* (
  workflow: CiJobBudgetWorkflow,
  population: CiJobBudgetPopulation
) {
  const github = yield* CiLaneTimingGithubClient;
  const now = yield* DateTime.now;
  const since = now.pipe(DateTime.subtract({ days: WINDOW_DAYS }), DateTime.formatIsoDateUtc);
  const readListing = (
    status: string,
    whenCutShort: (total: number) => Effect.Effect<ReadonlyArray<CiJobBudgetRun>, CiCommandError>,
    page = 1,
    earlier: ReadonlyArray<CiJobBudgetRun> = A.empty()
  ): Effect.Effect<ReadonlyArray<CiJobBudgetRun>, CiCommandError> =>
    github
      .getJson(
        `repos/{owner}/{repo}/actions/workflows/${workflow.id}/runs?status=${status}&created=${encodeURIComponent(`>=${since}`)}&${populationQuery(population)}&per_page=${PAGE_SIZE}&page=${page}`
      )
      .pipe(
        Effect.flatMap(decodeRuns),
        CiCommandError.mapError(`Failed to read the runs of ${workflow.name}.`),
        Effect.flatMap(({ total_count, workflow_runs }) => {
          const runs = A.appendAll(earlier, workflow_runs);
          const measured = ciJobBudgetRuns(runs, population);
          return hasEveryCiJobBudgetRun(measured) || total_count <= page * PAGE_SIZE
            ? Effect.succeed(measured)
            : page === LAST_SERVED_RUN_PAGE
              ? whenCutShort(total_count)
              : readListing(status, whenCutShort, page + 1, runs);
        })
      );
  const readEachConclusion = Effect.forEach(
    MEASURABLE_CONCLUSIONS,
    (conclusion) =>
      readListing(conclusion, (total) =>
        CiCommandError.make({
          message: `GitHub serves only the newest ${LAST_SERVED_RUN_PAGE * PAGE_SIZE} of ${total} runs of ${workflow.name} (${population}) that ended as ${conclusion}, and the check needs older ones.`,
        })
      ),
    { concurrency: 1 }
  ).pipe(Effect.map((listings) => ciJobBudgetRuns(A.sort(A.flatten(listings), newestRunFirst), population)));
  return yield* readListing("completed", () => readEachConclusion);
});

const readFirstAttempt = Effect.fn("Ci.readJobBudgetFirstAttempt")(function* (
  run: CiJobBudgetRun
): Effect.fn.Return<CiJobBudgetRun, CiCommandError, CiLaneTimingGithubClient> {
  if (run.run_attempt === 1) {
    return run;
  }
  const github = yield* CiLaneTimingGithubClient;
  return yield* github
    .getJson(`repos/{owner}/{repo}/actions/runs/${run.id}/attempts/1`)
    .pipe(Effect.flatMap(decodeRun), CiCommandError.mapError(`Failed to read the first attempt of run ${run.id}.`));
});

const readFirstAttemptJobs = Effect.fn("Ci.readJobBudgetJobs")(function* (
  run: CiJobBudgetRun
): Effect.fn.Return<CiJobBudgetRunJobs, CiCommandError, CiLaneTimingGithubClient> {
  const { conclusion, created_at } = yield* readFirstAttempt(run);
  const read = yield* collectCiWorkflowRunAttemptJobs(run.id, 1);
  return yield* A.match(read.partialReads, {
    onEmpty: () => Effect.succeed(CiJobBudgetRunJobs.make({ conclusion, created_at, jobs: read.jobs })),
    onNonEmpty: ([partial]) =>
      CiCommandError.make({ message: `Failed to read the jobs of run ${run.id}: ${partial.message}` }),
  });
});

const readRunJobs = Effect.fn("Ci.readJobBudgetRunJobs")(function* (
  runs: ReadonlyArray<CiJobBudgetRun>
): Effect.fn.Return<ReadonlyArray<CiJobBudgetRunJobs>, CiCommandError, CiLaneTimingGithubClient> {
  const [newest, older] = splitCiJobBudgetRuns(runs);
  const newestJobs = yield* Effect.forEach(newest, readFirstAttemptJobs, { concurrency: READ_CONCURRENCY });
  if (hasEveryCiJobBudgetTime(newestJobs)) {
    return newestJobs;
  }
  const olderJobs = yield* Effect.forEach(older, readFirstAttemptJobs, { concurrency: READ_CONCURRENCY });
  return A.appendAll(newestJobs, olderJobs);
});

/**
 * Measure every workflow of the repository.
 *
 * **Example** (Reference the measurement)
 *
 * ```ts
 * import { measureCiJobBudget } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(measureCiJobBudget("."))) // true
 * ```
 *
 * @param repoRoot - The checkout whose workflow files are still in use.
 * @returns The measured jobs with their verdicts.
 * @category use-cases
 * @since 0.0.0
 */
export const measureCiJobBudget = Effect.fn("Ci.measureJobBudget")(function* (
  repoRoot: string
): Effect.fn.Return<CiJobBudgetReport, CiCommandError, CiLaneTimingGithubClient | FileSystem.FileSystem | Path.Path> {
  const workflows = yield* readWorkflows(repoRoot);
  const listings = yield* Effect.forEach(
    A.cartesian(workflows, CiJobBudgetPopulation.literals),
    ([workflow, population]) =>
      Effect.map(readRuns(workflow, population), (runs) => ({ population, runs, workflow: workflow.name })),
    { concurrency: READ_CONCURRENCY }
  );
  const samples = yield* Effect.forEach(
    listings,
    ({ population, runs, workflow }) =>
      Effect.map(readRunJobs(runs), (jobs) => CiJobBudgetSample.make({ population, runs: jobs, workflow })),
    { concurrency: 1 }
  );
  return ciJobBudgetReport(samples);
});

const failOverBudget = (report: CiJobBudgetReport): Effect.Effect<void, CiCommandError> =>
  A.match(ciJobsOverBudget(report), {
    onEmpty: () => Effect.void,
    onNonEmpty: (rows) =>
      CiCommandError.make({
        message: `${A.length(rows)} over the four-minute budget: ${A.join(A.map(rows, renderCiJobOverBudget), "; ")}`,
      }),
  });

/**
 * The job time budget check subcommand.
 *
 * **Example** (Reference the command)
 *
 * ```ts
 * import { ciJobBudgetCommand } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciJobBudgetCommand.name) // "job-budget"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
// decision: ci-job-budget-judges-past-runs
export const ciJobBudgetCommand = Command.make("job-budget", {}, () =>
  pipe(
    findRepoRoot(),
    CiCommandError.mapError("Failed to find the repository root."),
    Effect.flatMap((repoRoot) =>
      measureCiJobBudget(repoRoot).pipe(
        Effect.provideServiceEffect(CiLaneTimingGithubClient, makeCiLaneTimingGithubClient()),
        withCiGithub(repoRoot)
      )
    ),
    Effect.tap((report) =>
      appendStepSummary(
        renderCiJobBudgetSummary(report),
        (summaryPath) => `Failed to append the job budget to ${summaryPath}.`
      )
    ),
    Effect.flatMap(failOverBudget),
    Effect.catchTag("CiCommandError", reportCiCommandError)
  )
).pipe(
  Command.withDescription("Fail when a CI job's median runner time over its last finished runs is over four minutes"),
  Command.provide(CiRunnerOutputsLive)
);
