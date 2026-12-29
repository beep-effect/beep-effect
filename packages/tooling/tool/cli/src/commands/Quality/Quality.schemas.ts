/**
 * Schema role file for the Quality command family.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting";
import { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
import { LiteralKit } from "@beep/schema";
import * as EffectRuntime from "effect/Effect";
import * as S from "effect/Schema";
import { GithubCheckMode as GithubCheckModeSchema } from "../../internal/repo-run/RepoRun.proofs.ts";
import type { GithubCheckMode as GithubCheckModeType } from "../../internal/repo-run/RepoRun.proofs.ts";

const $I = $RepoCliId.create("commands/Quality/Quality.schemas");

/**
 * **Example** (Decode a positive width)
 *
 * ```ts
 * import { QualityPositiveWidth } from "@beep/repo-cli/commands/Quality"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(QualityPositiveWidth)(3)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const QualityPositiveWidth = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("QualityPositiveWidth", { description: "A positive integer worker or task width." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type QualityPositiveWidth = typeof QualityPositiveWidth.Type;

/**
 * **Details**
 *
 * The fleet writes `~/.config/beep/host-budget.json` with schema
 * `fleet-host-budget/v1`. Only the `budget` widths a check run reads are
 * declared; every other field the file carries is ignored.
 *
 * **Example** (Decode a fleet host-budget file)
 *
 * ```ts
 * import { QualityHostBudgetFile } from "@beep/repo-cli/commands/Quality"
 * import * as S from "effect/Schema"
 *
 * const file = S.decodeUnknownSync(QualityHostBudgetFile)({
 *   schema: "fleet-host-budget/v1",
 *   budget: { run_cpus: 10, turbo_concurrency: 3, vitest_max_workers: 3 }
 * })
 * console.log(file.budget.turbo_concurrency) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityHostBudgetFile extends S.Opaque<QualityHostBudgetFile, { readonly brand: unique symbol }>()(
  S.Struct({
    schema: S.tag("fleet-host-budget/v1"),
    budget: S.Struct({
      run_cpus: QualityPositiveWidth,
      turbo_concurrency: QualityPositiveWidth,
      vitest_max_workers: QualityPositiveWidth,
    }),
  }).pipe(
    $I.annoteSchema("QualityHostBudgetFile", {
      description: "The widths a quality run reads from the fleet host-budget file.",
    })
  )
) {}

/**
 * Concurrency values supported by the hosted Check lane.
 *
 * **Example** (Inspect supported worker counts)
 *
 * ```ts
 * import { QualityCheckConcurrency } from "@beep/repo-cli/commands/Quality"
 * console.log(QualityCheckConcurrency.literals) // ["2", "3"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QualityCheckConcurrency = LiteralKit(["2", "3"]).pipe(
  $I.annoteSchema("QualityCheckConcurrency", { description: "Bounded hosted Check worker counts." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type QualityCheckConcurrency = typeof QualityCheckConcurrency.Type;

/**
 * Concurrency values a local quality run accepts from an environment override.
 *
 * **Details**
 *
 * Local Turbo graphs, policy lint phases and GitHub-check lane waves read
 * `BEEP_QUALITY_CHECK_CONCURRENCY` and `BEEP_QUALITY_CHEAP_GATE_CONCURRENCY`
 * through this domain when `CI` is unset. Hosted lanes keep the narrower
 * {@link QualityCheckConcurrency} domain, so a value an operator exports on a
 * workstation can never widen a hosted runner.
 *
 * **Example** (Inspect the local override domain)
 *
 * ```ts
 * import { QualityLocalConcurrencyOverride } from "@beep/repo-cli/commands/Quality"
 * console.log(QualityLocalConcurrencyOverride.literals.length) // 16
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QualityLocalConcurrencyOverride = LiteralKit([
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
]).pipe(
  $I.annoteSchema("QualityLocalConcurrencyOverride", {
    description: "Local quality concurrency override values, one to sixteen.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type QualityLocalConcurrencyOverride = typeof QualityLocalConcurrencyOverride.Type;

/**
 * Output-line prefix carrying the schema-backed GitHub-check run report.
 *
 * **Example** (Recognize a report line)
 *
 * ```ts
 * import { GITHUB_CHECK_RUN_REPORT_PREFIX } from "@beep/repo-cli/commands/Quality"
 * import * as Str from "effect/String"
 *
 * console.log(Str.startsWith(GITHUB_CHECK_RUN_REPORT_PREFIX)(`${GITHUB_CHECK_RUN_REPORT_PREFIX}{}`)) // true
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const GITHUB_CHECK_RUN_REPORT_PREFIX = "[beep-github-check-run] ";

/**
 * File name of the durable GitHub-check run report, written beside the inner-lane report.
 *
 * **Details**
 *
 * When {@link QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV} names the inner-lane
 * report, a GitHub-check battery appends one `github-check-run/v1` line,
 * carrying the wrapper's `parentLaneId`, to this file in the same directory
 * and prints no `[beep-github-check-run] ` line. For a Yeet run that is
 * `<run dir>/github-check-runs.ndjson` beside `inner-lanes.ndjson`.
 *
 * **Example** (Name the durable GitHub-check report)
 *
 * ```ts
 * import { GITHUB_CHECK_RUN_REPORT_FILE_NAME } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GITHUB_CHECK_RUN_REPORT_FILE_NAME) // "github-check-runs.ndjson"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const GITHUB_CHECK_RUN_REPORT_FILE_NAME = "github-check-runs.ndjson";

/**
 * Output-line prefix carrying execution facts for the lanes inside a wrapper.
 *
 * **Example** (Recognize a lane report line)
 *
 * ```ts
 * import { QUALITY_TASK_LANE_RUN_REPORT_PREFIX } from "@beep/repo-cli/commands/Quality"
 * import * as Str from "effect/String"
 *
 * console.log(Str.startsWith(QUALITY_TASK_LANE_RUN_REPORT_PREFIX)(`${QUALITY_TASK_LANE_RUN_REPORT_PREFIX}{}`)) // true
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const QUALITY_TASK_LANE_RUN_REPORT_PREFIX = "[beep-quality-task-lane-run] ";

/**
 * Environment key naming the durable NDJSON side channel for wrapper lane facts.
 *
 * **Example** (Pass the side-channel path)
 *
 * ```ts
 * import { QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV) // "BEEP_YEET_INNER_LANE_REPORT_PATH"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV = "BEEP_YEET_INNER_LANE_REPORT_PATH";

/**
 * Environment key joining a durable inner-lane report to its wrapper lane.
 *
 * **Example** (Pass the wrapper lane id)
 *
 * ```ts
 * import { QUALITY_TASK_LANE_RUN_PARENT_ID_ENV } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(QUALITY_TASK_LANE_RUN_PARENT_ID_ENV) // "BEEP_YEET_INNER_LANE_PARENT_ID"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const QUALITY_TASK_LANE_RUN_PARENT_ID_ENV = "BEEP_YEET_INNER_LANE_PARENT_ID";

/**
 * **Example** (Check quality task name membership)
 *
 * ```ts
 * import { QualityTaskName } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(QualityTaskName.is.lint("lint"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const QualityTaskName = LiteralKit(["build", "check", "test", "lint", "audit", "coverage"]).pipe(
  $I.annoteSchema("QualityTaskName", {
    description: "Canonical quality task name handled by beep-cli.",
  })
);

/**
 * **Example** (Annotate a value as QualityTaskName)
 *
 * ```ts
 * import type { QualityTaskName } from "@beep/repo-cli/commands/Quality"
 *
 * const task: QualityTaskName = "check"
 * console.log(task) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QualityTaskName = typeof QualityTaskName.Type;

/**
 * **Example** (Check quality task bypass arg name membership)
 *
 * ```ts
 * import { QualityTaskBypassArgName } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QualityTaskBypassArgName.is["--help"]("--help"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const QualityTaskBypassArgName = LiteralKit([
  "--completions",
  "--help",
  "--log-level",
  "--version",
  "-h",
  "-v",
]).pipe(
  $I.annoteSchema("QualityTaskBypassArgName", {
    description: "Root CLI flag names that must bypass the quality task fast path.",
  })
);

/**
 * **Example** (Annotate a value as QualityTaskBypassArgName)
 *
 * ```ts
 * import type { QualityTaskBypassArgName } from "@beep/repo-cli/commands/Quality/Quality.schemas"
 *
 * const flag: QualityTaskBypassArgName = "--help"
 * console.log(flag) // "--help"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QualityTaskBypassArgName = typeof QualityTaskBypassArgName.Type;

/**
 * **Example** (Check lint policy subcommand membership)
 *
 * ```ts
 * import { LintPolicySubcommand } from "@beep/repo-cli/test/Quality"
 *
 * console.log(LintPolicySubcommand.is.policy("policy"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const LintPolicySubcommand = LiteralKit(LINT_POLICY_SUBCOMMANDS).pipe(
  $I.annoteSchema("LintPolicySubcommand", {
    description: "Lint policy subcommands that remain owned by the full command tree.",
  })
);

/**
 * **Example** (Annotate a value as LintPolicySubcommand)
 *
 * ```ts
 * import type { LintPolicySubcommand } from "@beep/repo-cli/commands/Quality/Quality.schemas"
 *
 * const subcommand: LintPolicySubcommand = "package-scripts"
 * console.log(subcommand) // "package-scripts"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type LintPolicySubcommand = typeof LintPolicySubcommand.Type;

/**
 * **Example** (Check root audit mode membership)
 *
 * ```ts
 * import { RootAuditMode } from "@beep/repo-cli/test/Quality"
 *
 * console.log(RootAuditMode.is.github("github"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RootAuditMode = LiteralKit(["packages", "github"]).pipe(
  $I.annoteSchema("RootAuditMode", {
    description: "Root audit mode names supported by the quality task adapter.",
  })
);

/**
 * **Example** (Annotate a value as RootAuditMode)
 *
 * ```ts
 * import type { RootAuditMode } from "@beep/repo-cli/test/Quality"
 *
 * const mode: RootAuditMode = "packages"
 * console.log(mode) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type RootAuditMode = typeof RootAuditMode.Type;

/**
 * **Example** (Construct a package task profile)
 *
 * ```ts
 * import { PackageTaskProfile } from "@beep/repo-cli/commands/Quality"
 *
 * const profile = PackageTaskProfile.make({
 *   task: "lint",
 *   script: "beep:lint",
 *   fixScript: "beep:lint:fix"
 * })
 * console.log(profile.script)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PackageTaskProfile extends S.Opaque<PackageTaskProfile, { readonly brand: unique symbol }>()(
  S.Struct({
    task: QualityTaskName,
    script: S.String,
    fixScript: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("PackageTaskProfile", {
      description: "Package-local script profile used by the quality task adapter.",
    })
  )
) {}

/**
 * **Example** (Construct a quality task invocation)
 *
 * ```ts
 * import { QualityTaskInvocation } from "@beep/repo-cli/commands/Quality"
 *
 * const invocation = QualityTaskInvocation.make({
 *   task: "lint",
 *   args: ["--filter=@beep/repo-cli"],
 *   fix: false
 * })
 * console.log(invocation.task)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityTaskInvocation extends S.Opaque<QualityTaskInvocation, { readonly brand: unique symbol }>()(
  S.Struct({
    task: QualityTaskName,
    args: S.Array(S.String),
    fix: S.Boolean,
  }).pipe(
    $I.annoteSchema("QualityTaskInvocation", {
      description: "Result of parsing a quality command invocation.",
    })
  )
) {}

/**
 * Explicit machine profile used to tune future quality scheduling.
 *
 * **Example** (Check quality hardware profile membership)
 *
 * ```ts
 * import { QualityHardwareProfile } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(QualityHardwareProfile.is.workstation("workstation"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const QualityHardwareProfile = LiteralKit(["current", "workstation", "ci"]).pipe(
  $I.annoteSchema("QualityHardwareProfile", {
    description: "Named local hardware profile for quality scheduling guidance.",
  })
);

/**
 * Explicit machine profile used to tune future quality scheduling.
 *
 * **Example** (Annotate a value as QualityHardwareProfile)
 *
 * ```ts
 * import type { QualityHardwareProfile } from "@beep/repo-cli/commands/Quality"
 *
 * const profile: QualityHardwareProfile = "current"
 * console.log(profile) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QualityHardwareProfile = typeof QualityHardwareProfile.Type;

/**
 * **Details**
 *
 * `turboConcurrency` bounds the root `build`, `check`, `test` and `lint`
 * Turbo graphs; `policyLintConcurrency` bounds each lint-policy phase graph;
 * `cheapGateConcurrency` and `prePushLaneConcurrency` are the lanes one wave
 * of the matching local proof tier runs at once; `oxlintThreads` is the worker
 * count of the type-aware deprecated-API sweep and of the root documentation
 * oxlint pass. The `ci` profile carries the hosted values verbatim.
 *
 * **Example** (Construct a quality profile config)
 *
 * ```ts
 * import { QualityProfileConfig } from "@beep/repo-cli/commands/Quality"
 *
 * const config = QualityProfileConfig.make({
 *   profile: "current",
 *   turboConcurrency: 3,
 *   policyLintConcurrency: 4,
 *   cheapGateConcurrency: 4,
 *   prePushLaneConcurrency: 1,
 *   oxlintThreads: 4,
 *   notes: []
 * })
 * console.log(config.profile)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityProfileConfig extends S.Opaque<QualityProfileConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    profile: QualityHardwareProfile,
    turboConcurrency: S.Finite,
    policyLintConcurrency: S.Finite,
    cheapGateConcurrency: S.Finite,
    prePushLaneConcurrency: S.Finite,
    oxlintThreads: S.Finite,
    notes: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("QualityProfileConfig", {
      description: "Static quality scheduling settings for a hardware profile.",
    })
  )
) {}

/**
 * Where the host budget of a local quality run came from.
 *
 * **Example** (Check the derived source)
 *
 * ```ts
 * import { QualityHostBudgetSource } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(QualityHostBudgetSource.is.derived("derived")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const QualityHostBudgetSource = LiteralKit(["host-file", "derived"]).pipe(
  $I.annoteSchema("QualityHostBudgetSource", {
    description:
      "Origin of a host budget: the fleet host-budget file or the derivation from effective CPUs and memory.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type QualityHostBudgetSource = typeof QualityHostBudgetSource.Type;

/**
 * **Details**
 *
 * `runCpus` is the CPU count one check run may use; `turboConcurrency` is the
 * number of Turbo tasks at once and `vitestMaxWorkers` the workers of each
 * Vitest task, so their product stays within `runCpus`.
 *
 * **Example** (Describe a derived host budget)
 *
 * ```ts
 * import { QualityHostBudget } from "@beep/repo-cli/commands/Quality"
 *
 * const budget = QualityHostBudget.make({ source: "derived", runCpus: 10, turboConcurrency: 3, vitestMaxWorkers: 3 })
 * console.log(budget.turboConcurrency) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityHostBudget extends S.Opaque<QualityHostBudget, { readonly brand: unique symbol }>()(
  S.Struct({
    source: QualityHostBudgetSource,
    runCpus: QualityPositiveWidth,
    turboConcurrency: QualityPositiveWidth,
    vitestMaxWorkers: QualityPositiveWidth,
  }).pipe(
    $I.annoteSchema("QualityHostBudget", {
      description: "CPU, Turbo and Vitest widths one local check run may use on this host.",
    })
  )
) {}

/**
 * **Example** (Construct a quality profile detection)
 *
 * ```ts
 * import { QualityProfileDetection } from "@beep/repo-cli/commands/Quality"
 *
 * const detection = QualityProfileDetection.make({
 *   profile: "current",
 *   cpuCount: 8,
 *   memoryGiB: 16,
 *   config: {
 *     profile: "current",
 *     turboConcurrency: 3,
 *     policyLintConcurrency: 4,
 *     cheapGateConcurrency: 4,
 *     prePushLaneConcurrency: 1,
 *     oxlintThreads: 4,
 *     notes: []
 *   }
 * })
 * console.log(detection.profile)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityProfileDetection extends S.Opaque<QualityProfileDetection, { readonly brand: unique symbol }>()(
  S.Struct({
    profile: QualityHardwareProfile,
    cpuCount: S.Finite,
    memoryGiB: S.Finite,
    config: QualityProfileConfig,
    hostBudget: QualityHostBudget.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
  }).pipe(
    $I.annoteSchema("QualityProfileDetection", {
      description: "Detected quality profile plus host facts.",
    })
  )
) {}

/**
 * **Details**
 *
 * `cpuCount` is the process's effective CPU count,
 * `os.availableParallelism()`, which honours a cgroup CPU quota and cpuset.
 * `hostBudgetFile` is the decoded fleet host-budget file when one was read.
 *
 * **Example** (Describe a detection input)
 *
 * ```ts
 * import { QualityProfileDetectionInput } from "@beep/repo-cli/commands/Quality"
 *
 * const input = QualityProfileDetectionInput.make({ ci: false, cpuCount: 8, totalMemoryBytes: 16 })
 * console.log(input.cpuCount)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityProfileDetectionInput extends S.Opaque<
  QualityProfileDetectionInput,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ci: S.Boolean,
    cpuCount: S.Finite,
    totalMemoryBytes: S.Finite,
    hostBudgetFile: QualityHostBudgetFile.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(EffectRuntime.succeedNone)
    ),
  }).pipe(
    $I.annoteSchema("QualityProfileDetectionInput", {
      description: "Host facts used when selecting a quality profile.",
    })
  )
) {}

/**
 * **Details**
 *
 * The plan is the single source every local quality command reads its widths
 * from: the detected {@link QualityHardwareProfile}, the environment overrides
 * and the host budget. `ci` plans carry the hosted values
 * verbatim and never scale.
 *
 * **Example** (Describe a serial plan)
 *
 * ```ts
 * import { QualityConcurrencyPlan } from "@beep/repo-cli/commands/Quality"
 *
 * const plan = QualityConcurrencyPlan.make({
 *   profile: "current",
 *   rootTurbo: 3,
 *   policyLint: 4,
 *   cheapGates: 4,
 *   prePushLanes: 1,
 *   oxlintThreads: 4,
 *   notes: []
 * })
 * console.log(plan.rootTurbo) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityConcurrencyPlan extends S.Opaque<QualityConcurrencyPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    profile: QualityHardwareProfile,
    rootTurbo: S.Finite,
    policyLint: S.Finite,
    cheapGates: S.Finite,
    prePushLanes: S.Finite,
    oxlintThreads: S.Finite,
    vitestMaxWorkers: QualityPositiveWidth.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(EffectRuntime.succeedNone)
    ),
    notes: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("QualityConcurrencyPlan", {
      description: "Resolved concurrency widths for one local quality invocation.",
    })
  )
) {}

/**
 * GitHub check mode handled by `beep quality github-checks`.
 *
 * **Example** (Check github check mode membership)
 *
 * ```ts
 * import { GithubCheckMode } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckMode.is.quality("quality"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckMode = GithubCheckModeSchema;

/**
 * GitHub check mode handled by `beep quality github-checks`.
 *
 * **Example** (Annotate a value as GithubCheckMode)
 *
 * ```ts
 * import type { GithubCheckMode } from "@beep/repo-cli/commands/Quality"
 *
 * const mode: GithubCheckMode = "quality"
 * console.log(mode) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type GithubCheckMode = GithubCheckModeType;

/**
 * **Example** (Check github check lane stage membership)
 *
 * ```ts
 * import { GithubCheckLaneStage } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckLaneStage.is["repo-quality"]("repo-quality"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckLaneStage = LiteralKit(["repo-quality", "repo-sanity", "diff-security"]).pipe(
  $I.annoteSchema("GithubCheckLaneStage", {
    description: "Stage label for a GitHub check collector lane.",
  })
);

/**
 * **Example** (Annotate a value as GithubCheckLaneStage)
 *
 * ```ts
 * import type { GithubCheckLaneStage } from "@beep/repo-cli/commands/Quality"
 *
 * const stage: GithubCheckLaneStage = "repo-quality"
 * console.log(stage) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type GithubCheckLaneStage = typeof GithubCheckLaneStage.Type;

/**
 * Failure scheduling policy for local GitHub-check batteries.
 *
 * **Example** (Select aggregate diagnostics)
 *
 * ```ts
 * import { GithubCheckFailurePolicy } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckFailurePolicy.is["collect-all"]("collect-all")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GithubCheckFailurePolicy = LiteralKit(["fail-fast", "collect-all"]).pipe(
  $I.annoteSchema("GithubCheckFailurePolicy", {
    description: "Policy controlling whether local GitHub-check execution stops after the first failed wave.",
  })
);

/**
 * Decoded failure scheduling policy for local GitHub-check batteries.
 *
 * @see {@link GithubCheckFailurePolicy} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GithubCheckFailurePolicy = typeof GithubCheckFailurePolicy.Type;

/**
 * **Example** (Inspect the preflight wave)
 *
 * ```ts
 * import { GithubCheckLaneWave } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckLaneWave.is.preflight("preflight")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckLaneWave = LiteralKit(["preflight", "heavy", "test"]).pipe(
  $I.annoteSchema("GithubCheckLaneWave", {
    description: "Static cost-ordered execution wave for local GitHub-check lanes.",
  })
);

/**
 * @see {@link GithubCheckLaneWave} for the runtime schema and literal helpers.
 * @category models
 * @since 0.0.0
 */
export type GithubCheckLaneWave = typeof GithubCheckLaneWave.Type;

/**
 * **Details**
 *
 * A lane id names the command it runs and nothing else (TTC ruling 28), so the
 * tier a lane runs under is carried here as metadata rather than as an id
 * prefix. The same lane spec can therefore appear in both tiers under one id.
 *
 * **Example** (Identify the cheap tier)
 *
 * ```ts
 * import { GithubCheckLaneTier } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckLaneTier.is["cheap-gates"]("cheap-gates")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckLaneTier = LiteralKit(["cheap-gates", "pre-push"]).pipe(
  $I.annoteSchema("GithubCheckLaneTier", {
    description: "Local proof tier that schedules a GitHub-check lane.",
  })
);

/**
 * @see {@link GithubCheckLaneTier} for the runtime schema and literal helpers.
 * @category models
 * @since 0.0.0
 */
export type GithubCheckLaneTier = typeof GithubCheckLaneTier.Type;

/**
 * **Details**
 *
 * `shared` lanes run beside one another up to the tier's lane width.
 * `exclusive` lanes own mutable state another lane could touch (the Turbo task
 * graph's `dist/` outputs, the coverage shard artifacts, the SQL integration
 * resource, tracked files a codegen pass rewrites) and therefore run alone,
 * whatever the width.
 *
 * **Example** (Identify an exclusive lane)
 *
 * ```ts
 * import { GithubCheckLaneIsolation } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckLaneIsolation.is.exclusive("exclusive")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckLaneIsolation = LiteralKit(["shared", "exclusive"]).pipe(
  $I.annoteSchema("GithubCheckLaneIsolation", {
    description: "Whether a GitHub-check lane may share its wave chunk with other lanes.",
  })
);

/**
 * Decoded isolation marker for a GitHub-check lane.
 *
 * @see {@link GithubCheckLaneIsolation} for the runtime schema and literal helpers.
 * @category models
 * @since 0.0.0
 */
export type GithubCheckLaneIsolation = typeof GithubCheckLaneIsolation.Type;

/**
 * **Example** (Construct a github check lane spec)
 *
 * ```ts
 * import { GithubCheckLaneSpec } from "@beep/repo-cli/commands/Quality"
 * import { QualityTaskStep } from "@beep/repo-cli/test/Quality"
 *
 * const lane = GithubCheckLaneSpec.make({
 *   id: "quality:build",
 *   tier: "pre-push",
 *   stage: "repo-quality",
 *   wave: "heavy",
 *   blockedBy: [],
 *   step: QualityTaskStep.make({ label: "quality:build", command: "bun", args: ["run", "build"], cwd: "/repo" })
 * })
 * console.log(lane.id)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubCheckLaneSpec extends S.Opaque<GithubCheckLaneSpec, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    tier: GithubCheckLaneTier,
    stage: GithubCheckLaneStage,
    wave: GithubCheckLaneWave,
    blockedBy: S.Array(S.String),
    step: QualityTaskStep,
    isolation: GithubCheckLaneIsolation.pipe(
      S.withConstructorDefault(EffectRuntime.succeed(GithubCheckLaneIsolation.Enum.shared)),
      S.withDecodingDefaultKey(EffectRuntime.succeed(GithubCheckLaneIsolation.Enum.shared))
    ),
  }).pipe(
    $I.annoteSchema("GithubCheckLaneSpec", {
      description: "Executable lane specification for GitHub check collectors.",
    })
  )
) {}

/**
 * **Example** (Build a test wave)
 *
 * ```ts
 * import { GithubCheckLaneWaveSpec } from "@beep/repo-cli/commands/Quality"
 *
 * const wave = GithubCheckLaneWaveSpec.make({ lanes: [], wave: "test" })
 * console.log(wave.wave)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubCheckLaneWaveSpec extends S.Opaque<GithubCheckLaneWaveSpec, { readonly brand: unique symbol }>()(
  S.Struct({
    wave: GithubCheckLaneWave,
    lanes: S.Array(GithubCheckLaneSpec),
  }).pipe(
    $I.annoteSchema("GithubCheckLaneWaveSpec", {
      description: "One ordered execution wave of local GitHub-check lanes.",
    })
  )
) {}

/**
 * **Example** (Identify an early stop)
 *
 * ```ts
 * import { GithubCheckLaneRunStatus } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GithubCheckLaneRunStatus.is["not-run-early-stop"]("not-run-early-stop")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GithubCheckLaneRunStatus = LiteralKit(["passed", "failed", "skipped", "not-run-early-stop"]).pipe(
  $I.annoteSchema("GithubCheckLaneRunStatus", {
    description: "Terminal status of one lane in a local GitHub-check wave run.",
  })
);

/**
 * @see {@link GithubCheckLaneRunStatus} for the runtime schema and literal helpers.
 * @category models
 * @since 0.0.0
 */
export type GithubCheckLaneRunStatus = typeof GithubCheckLaneRunStatus.Type;

const OptionalLaneRunString = S.String.pipe(
  S.OptionFromOptionalKey,
  S.withConstructorDefault(EffectRuntime.succeedNone)
);
const OptionalLaneRunFinite = S.Finite.pipe(
  S.OptionFromOptionalKey,
  S.withConstructorDefault(EffectRuntime.succeedNone)
);
const NullableLaneInputDigest = S.OptionFromNullOr(S.String).pipe(
  S.withConstructorDefault(EffectRuntime.succeedNone),
  S.withDecodingDefaultKey(EffectRuntime.succeed(null))
);
/**
 * **Details**
 *
 * `inputDigest` encodes absence as `null`; callers supply a digest only when it
 * comes from the executor, such as a Turbo task hash.
 *
 * `commandText` is the lane's own launch command. Yeet reads it back as the
 * lane's repair command when no known sub-lane hint applies, so a red lane
 * never needs a broad output scan to name what to rerun.
 *
 * A failed lane resolves its digest like a passed one (ruling 72).
 *
 * **Example** (Record a completed lane)
 *
 * ```ts
 * import { QualityTaskLaneRun } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const lane = QualityTaskLaneRun.make({
 *   id: "quality:check",
 *   label: "quality:check",
 *   status: "passed",
 *   startedAt: O.some("2026-09-03T00:00:00.000Z"),
 *   endedAt: O.some("2026-09-03T00:00:01.000Z"),
 *   durationMs: O.some(1000),
 *   exitCode: O.some(0),
 *   inputDigest: O.none(),
 *   commandText: O.some("bun run check")
 * })
 * console.log(lane.status) // "passed"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityTaskLaneRun extends S.Opaque<QualityTaskLaneRun, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    label: S.String,
    status: GithubCheckLaneRunStatus,
    reason: OptionalLaneRunString,
    startedAt: OptionalLaneRunString,
    endedAt: OptionalLaneRunString,
    durationMs: OptionalLaneRunFinite,
    exitCode: OptionalLaneRunFinite,
    inputDigest: NullableLaneInputDigest,
    commandText: OptionalLaneRunString,
  }).pipe(
    $I.annoteSchema("QualityTaskLaneRun", {
      description: "Timing and outcome facts for one lane executed inside a wrapper command.",
    })
  )
) {}

/**
 * **Example** (Build an empty lane report)
 *
 * ```ts
 * import { QualityTaskLaneRunReport } from "@beep/repo-cli/commands/Quality"
 *
 * const report = QualityTaskLaneRunReport.make({
 *   schemaVersion: "quality-task-lane-run/v1",
 *   lanes: []
 * })
 * console.log(report.lanes.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityTaskLaneRunReport extends S.Opaque<QualityTaskLaneRunReport, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("quality-task-lane-run/v1"),
    parentLaneId: OptionalLaneRunString,
    lanes: S.Array(QualityTaskLaneRun),
  }).pipe(
    $I.annoteSchema("QualityTaskLaneRunReport", {
      description: "Machine-readable execution facts emitted by a quality or CI lane wrapper.",
    })
  )
) {}

/**
 * **Example** (Record an early-stopped lane)
 *
 * ```ts
 * import { GithubCheckLaneRun } from "@beep/repo-cli/commands/Quality"
 *
 * const lane = GithubCheckLaneRun.make({
 *   id: "quality:doctest",
 *   stage: "repo-quality",
 *   status: "not-run-early-stop",
 *   wave: "test"
 * })
 * console.log(lane.status)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubCheckLaneRun extends S.Opaque<GithubCheckLaneRun, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    stage: GithubCheckLaneStage,
    status: GithubCheckLaneRunStatus,
    reason: OptionalLaneRunString,
    wave: GithubCheckLaneWave,
  }).pipe(
    $I.annoteSchema("GithubCheckLaneRun", {
      description: "One lane outcome in a local GitHub-check wave report.",
    })
  )
) {}

/**
 * **Example** (Record a fail-fast run)
 *
 * ```ts
 * import { GithubCheckRunReport } from "@beep/repo-cli/commands/Quality"
 *
 * const report = GithubCheckRunReport.make({
 *   failurePolicy: "fail-fast",
 *   lanes: [],
 *   schemaVersion: "github-check-run/v1"
 * })
 * console.log(report.failurePolicy)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubCheckRunReport extends S.Opaque<GithubCheckRunReport, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("github-check-run/v1"),
    parentLaneId: OptionalLaneRunString,
    failurePolicy: GithubCheckFailurePolicy,
    lanes: S.Array(GithubCheckLaneRun),
    firstRed: S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
    skippedAfterRed: S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
      S.withConstructorDefault(EffectRuntime.succeed(0)),
      S.withDecodingDefaultTypeKey(EffectRuntime.succeed(0))
    ),
  }).pipe(
    $I.annoteSchema("GithubCheckRunReport", {
      description: "Machine-readable lane outcomes and failure policy for a local GitHub-check wave run.",
    })
  )
) {}
