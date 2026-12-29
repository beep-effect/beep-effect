/**
 * Schemas of the job time budget check (`beep ci job-budget`): the GitHub
 * listings it reads, the runs it measures and the verdict on each job.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { CiWorkflowJob } from "./WorkflowJobs.ts";

const $I = $RepoCliId.create("commands/Ci/JobBudget.schemas");

/**
 * The longest median runner time a CI job may have, in seconds.
 *
 * **Example** (Judge a median)
 *
 * ```ts
 * import { CI_JOB_BUDGET_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(251 > CI_JOB_BUDGET_SECONDS) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_JOB_BUDGET_SECONDS = 240;

/**
 * **Details**
 *
 * GitHub keeps a deleted workflow in this listing. Its own workflows, such as
 * Dependabot, have a path under `dynamic/` and no file in the repository.
 *
 * **Example** (Describe a workflow)
 *
 * ```ts
 * import { CiJobBudgetWorkflow } from "@beep/repo-cli/commands/Ci"
 *
 * const workflow = CiJobBudgetWorkflow.make({ id: 1, name: "Check", path: ".github/workflows/check.yml" })
 * console.log(workflow.name) // "Check"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetWorkflow extends S.Opaque<CiJobBudgetWorkflow, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.Finite,
    name: S.String,
    path: S.String,
  }).pipe(
    $I.annoteSchema("CiJobBudgetWorkflow", {
      description: "One workflow GitHub has registered for the repository, whether or not its file still exists.",
    })
  )
) {}

/**
 * **Example** (Describe an empty listing)
 *
 * ```ts
 * import { CiJobBudgetWorkflowsPage } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiJobBudgetWorkflowsPage.make({ total_count: 0, workflows: [] }).total_count) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetWorkflowsPage extends S.Opaque<CiJobBudgetWorkflowsPage, { readonly brand: unique symbol }>()(
  S.Struct({
    total_count: S.Finite,
    workflows: S.Array(CiJobBudgetWorkflow),
  }).pipe(
    $I.annoteSchema("CiJobBudgetWorkflowsPage", {
      description: "One page of the repository's workflow listing with GitHub's own total.",
    })
  )
) {}

/**
 * **Details**
 *
 * Two forks can use the same branch name, so the head repository tells their
 * pull requests apart. GitHub returns none for a fork that was deleted. A
 * completed run was last updated when it ended. After a rerun, the end and the
 * conclusion are those of the attempt that `run_attempt` counts.
 *
 * **Example** (Describe a run)
 *
 * ```ts import.meta.vitest name="Describe a run"
 * import { CiJobBudgetRun } from "@beep/repo-cli/commands/Ci"
 *
 * const run = CiJobBudgetRun.make({
 *   conclusion: "success",
 *   created_at: "2026-12-24T10:37:00Z",
 *   event: "push",
 *   head_branch: "main",
 *   head_repository: { id: 7 },
 *   id: 42,
 *   run_attempt: 1,
 *   updated_at: "2026-12-24T10:41:00Z",
 * })
 * run.id // => 42
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetRun extends S.Opaque<CiJobBudgetRun, { readonly brand: unique symbol }>()(
  S.Struct({
    conclusion: S.NullOr(S.String),
    created_at: S.String,
    event: S.String,
    head_branch: S.NullOr(S.String),
    head_repository: S.NullOr(S.Struct({ id: S.Finite })),
    id: S.Finite,
    run_attempt: S.optionalKey(S.Int),
    updated_at: S.String,
  }).pipe(
    $I.annoteSchema("CiJobBudgetRun", {
      description:
        "The identity, attempt, start, end, trigger, head repository, head branch and conclusion of one completed workflow run.",
    })
  )
) {}

/**
 * **Example** (Describe an empty page)
 *
 * ```ts
 * import { CiJobBudgetRunsPage } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiJobBudgetRunsPage.make({ total_count: 0, workflow_runs: [] }).workflow_runs.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetRunsPage extends S.Opaque<CiJobBudgetRunsPage, { readonly brand: unique symbol }>()(
  S.Struct({
    total_count: S.Finite,
    workflow_runs: S.Array(CiJobBudgetRun),
  }).pipe(
    $I.annoteSchema("CiJobBudgetRunsPage", {
      description: "One page of a workflow's completed runs, newest first, with GitHub's own total.",
    })
  )
) {}

/**
 * **Details**
 *
 * The same job can run different work on a pull request and on `main`, so each
 * population has its own median.
 *
 * **Example** (List the populations)
 *
 * ```ts
 * import { CiJobBudgetPopulation } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiJobBudgetPopulation.literals) // ["main", "pull-request"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiJobBudgetPopulation = LiteralKit(["main", "pull-request"]).pipe(
  $I.annoteSchema("CiJobBudgetPopulation", {
    description: "The runs of a workflow that share one median: those on the default branch or those of pull requests.",
  })
);

/**
 * **Example** (Name a population)
 *
 * ```ts
 * import type { CiJobBudgetPopulation } from "@beep/repo-cli/commands/Ci"
 *
 * const population: CiJobBudgetPopulation = "main"
 * console.log(population) // "main"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiJobBudgetPopulation = typeof CiJobBudgetPopulation.Type;

/**
 * **Example** (Describe a run without jobs)
 *
 * ```ts import.meta.vitest name="Describe a run without jobs"
 * import { CiJobBudgetRunJobs } from "@beep/repo-cli/commands/Ci"
 *
 * CiJobBudgetRunJobs.make({ conclusion: "success", created_at: "2026-12-24T10:37:00Z", jobs: [] }).jobs.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetRunJobs extends S.Opaque<CiJobBudgetRunJobs, { readonly brand: unique symbol }>()(
  S.Struct({
    conclusion: S.NullOr(S.String),
    created_at: S.String,
    jobs: S.Array(CiWorkflowJob),
  }).pipe(
    $I.annoteSchema("CiJobBudgetRunJobs", {
      description: "The first-attempt jobs of one chosen run, with its conclusion and the time GitHub created it.",
    })
  )
) {}

/**
 * **Example** (Describe a workflow without runs)
 *
 * ```ts
 * import { CiJobBudgetSample } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiJobBudgetSample.make({ population: "main", runs: [], workflow: "Check" }).runs.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetSample extends S.Opaque<CiJobBudgetSample, { readonly brand: unique symbol }>()(
  S.Struct({
    population: CiJobBudgetPopulation,
    runs: S.Array(CiJobBudgetRunJobs),
    workflow: S.String,
  }).pipe(
    $I.annoteSchema("CiJobBudgetSample", {
      description: "The first-attempt jobs of the measured runs of one workflow and population, newest run first.",
    })
  )
) {}

/**
 * **Details**
 *
 * The check does not judge a job with `too-few-runs` or an `unlisted` one,
 * which no run of the workflow's last three days names. The step summary lists
 * both with their times, so a slow job stays visible.
 *
 * **Example** (List the verdicts)
 *
 * ```ts
 * import { CiJobBudgetVerdict } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiJobBudgetVerdict.is["over-budget"]("over-budget")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiJobBudgetVerdict = LiteralKit(["over-budget", "within-budget", "too-few-runs", "unlisted"]).pipe(
  $I.annoteSchema("CiJobBudgetVerdict", {
    description:
      "Whether a job's median runner time fits the budget. A job with too few measured runs, or one no recent run lists, is not judged.",
  })
);

/**
 * **Example** (Name a verdict)
 *
 * ```ts
 * import type { CiJobBudgetVerdict } from "@beep/repo-cli/commands/Ci"
 *
 * const verdict: CiJobBudgetVerdict = "within-budget"
 * console.log(verdict) // "within-budget"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiJobBudgetVerdict = typeof CiJobBudgetVerdict.Type;

/**
 * **Example** (Describe a job over budget)
 *
 * ```ts
 * import { CiJobBudgetRow } from "@beep/repo-cli/commands/Ci"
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
 * console.log(row.medianSeconds) // 260
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetRow extends S.Opaque<CiJobBudgetRow, { readonly brand: unique symbol }>()(
  S.Struct({
    job: S.String,
    medianSeconds: S.Finite,
    population: CiJobBudgetPopulation,
    samples: S.Finite,
    slowestSeconds: S.Finite,
    verdict: CiJobBudgetVerdict,
    workflow: S.String,
  }).pipe(
    $I.annoteSchema("CiJobBudgetRow", {
      description:
        "The median and slowest runner time of one job over its green and cut-off first attempts, with the verdict.",
    })
  )
) {}

/**
 * **Example** (Describe an empty report)
 *
 * ```ts
 * import { CiJobBudgetReport } from "@beep/repo-cli/commands/Ci"
 *
 * const report = CiJobBudgetReport.make({ neverGreen: [], rows: [], unmeasured: ["Heavy"] })
 * console.log(report.unmeasured) // ["Heavy"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiJobBudgetReport extends S.Opaque<CiJobBudgetReport, { readonly brand: unique symbol }>()(
  S.Struct({
    neverGreen: S.Array(S.String),
    rows: S.Array(CiJobBudgetRow),
    unmeasured: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("CiJobBudgetReport", {
      description:
        "Every measured job, slowest median first, the jobs that failed without one measured time and the workflows with no measured job in the window.",
    })
  )
) {}
