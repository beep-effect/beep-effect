/**
 * Schema role file for the Quality command family.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting";
import { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
import { LiteralKit, SchemaUtils } from "@beep/schema";
import { A } from "@beep/utils";
import * as EffectRuntime from "effect/Effect";
import { dual } from "effect/Function";
import * as S from "effect/Schema";
import { QualityHostBudgetFile, QualityPositiveWidth } from "../../internal/repo-run/MemoryStats.schemas.ts";
import {
  GITHUB_CHECK_MODE_VALUES,
  GithubCheckMode as GithubCheckModeSchema,
} from "../../internal/repo-run/RepoRun.proofs.ts";
import type * as Effect from "effect/Effect";
import type * as AST from "effect/SchemaAST";
import type { GithubCheckMode as GithubCheckModeType } from "../../internal/repo-run/RepoRun.proofs.ts";

export { QualityHostBudgetFile, QualityPositiveWidth } from "../../internal/repo-run/MemoryStats.schemas.ts";

const $I = $RepoCliId.create("commands/Quality/Quality.schemas");

/**
 * **Example** (Select the bounded Oxlint program)
 * ```ts
 * import { PolicySweepProgram } from "@beep/repo-cli/commands/Quality"
 * console.log(PolicySweepProgram.Enum.oxlint)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const PolicySweepProgram = LiteralKit(["oxlint", "turbo"]).pipe(
  $I.annoteSchema("PolicySweepProgram", { description: "Executable program selected for a full policy sweep." })
);

/**
 * @see {@link PolicySweepProgram} for the literal domain this type decodes from.
 * @category configuration
 * @since 0.0.0
 */
export type PolicySweepProgram = typeof PolicySweepProgram.Type;

/**
 * **Example** (Keep the bounded Oxlint sweep)
 * ```ts
 * import { LintPolicySweeps } from "@beep/repo-cli/commands/Quality"
 * console.log(LintPolicySweeps.make({ schemaVersion: "lint-policy-sweeps/v1", deprecatedApis: "oxlint" }))
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export class LintPolicySweeps extends S.Opaque<LintPolicySweeps, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("lint-policy-sweeps/v1"),
    deprecatedApis: PolicySweepProgram,
  }).pipe($I.annoteSchema("LintPolicySweeps", { description: "Versioned full-scope lint policy program selection." }))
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
 * const subcommand: LintPolicySubcommand = "schema-first"
 * console.log(subcommand) // "schema-first"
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
 *   docgenParallel: 3,
 *   fullProofSlots: 1,
 *   reviewFixSlots: 1,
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
    docgenParallel: S.Finite,
    fullProofSlots: S.Finite,
    reviewFixSlots: S.Finite,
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
 * **Details**
 *
 * `holder` is the file name of the run that owns the slot and `born` is that
 * file's birth time, so the slot keeps its place in the queue after the
 * holder's own file is gone.
 *
 * **Example** (Name the slot a nested run belongs to)
 *
 * ```ts
 * import { QualityHostRunSlot } from "@beep/repo-cli/commands/Quality"
 *
 * const slot = QualityHostRunSlot.make({ holder: "4242-k3x9", born: 1_766_300_000_000 })
 * console.log(slot.holder) // "4242-k3x9"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityHostRunSlot extends S.Opaque<QualityHostRunSlot, { readonly brand: unique symbol }>()(
  S.Struct({
    holder: S.String.check(S.isPattern(/^[0-9]+(?:-[^/]*)?$/u)),
    born: S.Finite,
  }).pipe(
    $I.annoteSchema("QualityHostRunSlot", {
      description: "The host slot a registered run belongs to: its holder's file name and birth time.",
    })
  )
) {}

/**
 * **Details**
 *
 * The contents of one file under `~/.cache/beep/host-runs/`, shared with
 * inventory-import. A `light` run never waits, so it holds no slot. `namespace`
 * and `start` say which process the file name's PID means: a PID read from
 * another namespace, or reused since, is a different process. `slot` is present
 * on a nested run, on a run that has taken its slot, and on one that had to
 * write its file again. `since` is when the run took its slot, in epoch
 * milliseconds. An empty
 * file is a run that recorded nothing and is known by its PID alone.
 *
 * **Example** (Describe a run that never waits)
 *
 * ```ts
 * import { QualityHostRunRecord } from "@beep/repo-cli/commands/Quality"
 *
 * const record = QualityHostRunRecord.make({ light: true })
 * console.log(record.schema) // "beep-host-run/v1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityHostRunRecord extends S.Opaque<QualityHostRunRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    schema: S.tag("beep-host-run/v1"),
    light: S.Boolean,
    namespace: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
    start: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
    slot: QualityHostRunSlot.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
    since: S.Finite.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
  }).pipe(
    $I.annoteSchema("QualityHostRunRecord", {
      description: "What a local quality or check run records about itself in the host run registry.",
    })
  )
) {}

/**
 * **Example** (Read a registration back)
 *
 * ```ts
 * import { QualityHostRunRecordJson } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeUnknownOption(QualityHostRunRecordJson)('{"schema":"beep-host-run/v1","light":true}')
 * console.log(O.isSome(read)) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const QualityHostRunRecordJson = S.fromJsonString(QualityHostRunRecord).pipe(
  $I.annoteSchema("QualityHostRunRecordJson", { description: "JSON text of one host run registration." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type QualityHostRunRecordJson = typeof QualityHostRunRecordJson.Type;

/**
 * **Details**
 *
 * Only an admitted run holds a host slot. A run that is not admitted divides
 * its widths by `divisor` and still takes admission scaling.
 *
 * **Example** (Describe a run that holds a slot)
 *
 * ```ts
 * import { QualityHostRunAdmission } from "@beep/repo-cli/commands/Quality"
 *
 * const admission = QualityHostRunAdmission.make({ divisor: 1, admitted: true })
 * console.log(admission.admitted) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityHostRunAdmission extends S.Opaque<QualityHostRunAdmission, { readonly brand: unique symbol }>()(
  S.Struct({
    divisor: QualityPositiveWidth,
    admitted: S.Boolean,
  }).pipe(
    $I.annoteSchema("QualityHostRunAdmission", {
      description: "How a local run starts: whether it holds a host slot, and the divisor of its widths.",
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
 *     docgenParallel: 3,
 *     fullProofSlots: 1,
 *     reviewFixSlots: 1,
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
    hostRuns: S.Int.check(S.isGreaterThan(0)).pipe(
      S.annotateKey({ description: "Active local quality and check runs observed at startup, including this run." }),
      S.withConstructorDefault(EffectRuntime.succeed(1)),
      S.withDecodingDefaultTypeKey(EffectRuntime.succeed(1))
    ),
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
 * Admission tokens observed on the host when a local concurrency plan was resolved.
 *
 * **Example** (Describe an idle host)
 *
 * ```ts
 * import { QualityAdmissionLoad } from "@beep/repo-cli/commands/Quality"
 *
 * const load = QualityAdmissionLoad.make({ activeTokens: 0, capacityTokens: 8 })
 * console.log(load.capacityTokens) // 8
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QualityAdmissionLoad extends S.Opaque<QualityAdmissionLoad, { readonly brand: unique symbol }>()(
  S.Struct({
    activeTokens: S.Finite,
    capacityTokens: S.Finite,
  }).pipe(
    $I.annoteSchema("QualityAdmissionLoad", {
      description: "Admission tokens held by other heavy runs and the host's token capacity.",
    })
  )
) {}

/**
 * **Details**
 *
 * The plan is the single source every local quality command reads its widths
 * from: the detected {@link QualityHardwareProfile}, the environment overrides
 * that already applied before this plan existed, and the admission tokens
 * other heavy runs hold on the host. `ci` plans carry the hosted values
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
    admission: QualityAdmissionLoad.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(EffectRuntime.succeedNone)),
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
 * GitHub check mode values as CLI flag choices.
 *
 * **Example** (Read the first flag choice)
 *
 * ```ts
 * import { githubCheckModeFlagChoices } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckModeFlagChoices[0])
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const githubCheckModeFlagChoices: ReadonlyArray<readonly [GithubCheckMode, GithubCheckMode]> = A.map(
  GITHUB_CHECK_MODE_VALUES,
  (mode) => [mode, mode] as const
);

/**
 * **Example** (Check fallow quality feature family membership)
 *
 * ```ts
 * import { FallowQualityFeatureFamily } from "@beep/repo-cli/test/Quality"
 *
 * console.log(FallowQualityFeatureFamily.is.audit("audit"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const FallowQualityFeatureFamily = LiteralKit([
  "audit",
  "dead-code",
  "health",
  "boundaries",
  "flags",
  "security",
  "fix-preview",
  "runtime-coverage",
  "editor-mcp-hooks",
]).pipe(
  $I.annoteSchema("FallowQualityFeatureFamily", {
    description: "Fallow feature family row tracked by the quality-enforcement matrix.",
  })
);

/**
 * **Example** (Annotate a value as FallowQualityFeatureFamily)
 *
 * ```ts
 * import type { FallowQualityFeatureFamily } from "@beep/repo-cli/test/Quality"
 *
 * const family: FallowQualityFeatureFamily = "security"
 * console.log(family) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type FallowQualityFeatureFamily = typeof FallowQualityFeatureFamily.Type;

/**
 * **Example** (Check fallow quality ci mode membership)
 *
 * ```ts
 * import { FallowQualityCiMode } from "@beep/repo-cli/test/Quality"
 *
 * console.log(FallowQualityCiMode.is["blocking-check"]("blocking-check"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const FallowQualityCiMode = LiteralKit(["none", "advisory-artifact", "warning-check", "blocking-check"]).pipe(
  $I.annoteSchema("FallowQualityCiMode", {
    description: "CI posture for a Fallow feature-family matrix row.",
  })
);

/**
 * **Example** (Annotate a value as FallowQualityCiMode)
 *
 * ```ts
 * import type { FallowQualityCiMode } from "@beep/repo-cli/commands/Quality/Quality.schemas"
 *
 * const mode: FallowQualityCiMode = "blocking-check"
 * console.log(mode) // "blocking-check"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type FallowQualityCiMode = typeof FallowQualityCiMode.Type;

/**
 * **Example** (Check fallow quality promotion status membership)
 *
 * ```ts
 * import { FallowQualityPromotionStatus } from "@beep/repo-cli/test/Quality"
 *
 * console.log(FallowQualityPromotionStatus.is.blocking("blocking"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const FallowQualityPromotionStatus = LiteralKit([
  "research",
  "advisory",
  "candidate-blocking",
  "blocking",
  "deferred",
  "rejected",
]).pipe(
  $I.annoteSchema("FallowQualityPromotionStatus", {
    description: "Promotion posture for a Fallow feature-family matrix row.",
  })
);

/**
 * **Example** (Annotate a value as FallowQualityPromotionStatus)
 *
 * ```ts
 * import type { FallowQualityPromotionStatus } from "@beep/repo-cli/commands/Quality/Quality.schemas"
 *
 * const status: FallowQualityPromotionStatus = "blocking"
 * console.log(status) // "blocking"
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type FallowQualityPromotionStatus = typeof FallowQualityPromotionStatus.Type;

/**
 * **Example** (Construct a github checks fallow feature matrix row)
 *
 * ```ts
 * import { GithubChecksFallowFeatureMatrixRow } from "@beep/repo-cli/test/Quality"
 *
 * const row = GithubChecksFallowFeatureMatrixRow.make({
 *   featureFamily: "security",
 *   ciMode: "blocking-check",
 *   promotionStatus: "blocking"
 * })
 * console.log(row.featureFamily)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubChecksFallowFeatureMatrixRow extends S.Opaque<
  GithubChecksFallowFeatureMatrixRow,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    featureFamily: FallowQualityFeatureFamily,
    ciMode: FallowQualityCiMode,
    promotionStatus: FallowQualityPromotionStatus,
  }).pipe(
    $I.annoteSchema("GithubChecksFallowFeatureMatrixRow", {
      description: "Minimal Fallow feature-matrix row used by GitHub check plan contract validation.",
    })
  )
) {}

/**
 * **Example** (Construct a github checks fallow feature matrix)
 *
 * ```ts
 * import { GithubChecksFallowFeatureMatrix } from "@beep/repo-cli/commands/Quality"
 *
 * const matrix = GithubChecksFallowFeatureMatrix.make({ features: [] })
 * console.log(matrix.features.length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubChecksFallowFeatureMatrix extends S.Opaque<
  GithubChecksFallowFeatureMatrix,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    features: S.Array(GithubChecksFallowFeatureMatrixRow),
  }).pipe(
    $I.annoteSchema("GithubChecksFallowFeatureMatrix", {
      description: "Minimal Fallow feature matrix used by GitHub check plan contract validation.",
    })
  )
) {}

/**
 * Decode unknown JSONC data into the Fallow feature matrix contract.
 *
 * **Example** (Reference the feature matrix decoder)
 *
 * ```ts
 * import { decodeGithubChecksFallowFeatureMatrix } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect";
 * const program = Effect.succeed(decodeGithubChecksFallowFeatureMatrix)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const decodeGithubChecksFallowFeatureMatrix: {
  (options?: AST.ParseOptions): (input: unknown) => Effect.Effect<GithubChecksFallowFeatureMatrix, S.SchemaError>;
  (input: unknown, options?: AST.ParseOptions): Effect.Effect<GithubChecksFallowFeatureMatrix, S.SchemaError>;
} = dual(SchemaUtils.isCodecDataFirst, S.decodeUnknownEffect(GithubChecksFallowFeatureMatrix));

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
export const GithubCheckLaneWave = LiteralKit(["preflight", "heavy", "test", "documentation"]).pipe(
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
 * prefix. The same lane spec can therefore appear in both tiers under one id,
 * which is what lets the lane-proof store and remediation hints share a
 * single name.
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
 * **Example** (Build a documentation wave)
 *
 * ```ts
 * import { GithubCheckLaneWaveSpec } from "@beep/repo-cli/commands/Quality"
 *
 * const wave = GithubCheckLaneWaveSpec.make({ lanes: [], wave: "documentation" })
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
 * **Details**
 *
 * The dependency-closure contract test must be reviewed before expanding this
 * list or changing any selected task's Turbo inputs. Markdown lanes stay live.
 *
 * **Example** (Inspect the bounded opt-in)
 *
 * ```ts
 * import { ReportOnlyInertLaneId } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(ReportOnlyInertLaneId.literals.length) // 2
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const ReportOnlyInertLaneId = LiteralKit(["quality:jsdoc-ratchet:regenerated", "lint:effect-imports"]).pipe(
  $I.annoteSchema("ReportOnlyInertLaneId", {
    description: "Source-only cheap lanes qualified for clean report-only branch diffs.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type ReportOnlyInertLaneId = typeof ReportOnlyInertLaneId.Type;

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
export const GithubCheckLaneRunStatus = LiteralKit([
  "passed",
  "reused",
  "failed",
  "skipped",
  "not-run-early-stop",
]).pipe(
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
 *   id: "quality:docgen",
 *   stage: "repo-quality",
 *   status: "not-run-early-stop",
 *   wave: "documentation"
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
