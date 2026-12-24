/**
 * Schema role file for the Quality command family.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting";
import { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { CacheEvidenceReference } from "@beep/repo-configs/cache";
import { LiteralKit, SchemaUtils } from "@beep/schema";
import { A } from "@beep/utils";
import * as EffectRuntime from "effect/Effect";
import * as Equal from "effect/Equal";
import { dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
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
export const GithubCheckLaneStage = LiteralKit(["repo-quality", "repo-sanity", "diff-security", "environment"]).pipe(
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
 * which is what lets the lane-proof ledger, remediation hints, and the wave
 * seed key on a single name.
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
 * Confidence class controlling whether one red may stop a local proof wave.
 *
 * **Example** (Identify a precise gate)
 *
 * ```ts
 * import { GatePrecisionClass } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GatePrecisionClass.is.precise("precise")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GatePrecisionClass = LiteralKit(["precise", "imprecise"]).pipe(
  $I.annoteSchema("GatePrecisionClass", {
    description: "Whether a gate red is direct enough to stop scheduling the remaining local proof wave.",
  })
);

/**
 * Confidence class controlling whether one red may stop a local proof wave.
 *
 * @see {@link GatePrecisionClass} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GatePrecisionClass = typeof GatePrecisionClass.Type;

/**
 * Scheduling decision recorded when a GitHub-check lane turns red.
 *
 * **Example** (Identify a stopping red)
 *
 * ```ts
 * import { GateRedSchedulingDecision } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateRedSchedulingDecision.is["stop-after-red"]("stop-after-red")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateRedSchedulingDecision = LiteralKit(["stop-after-red", "continue-after-imprecise-red"]).pipe(
  $I.annoteSchema("GateRedSchedulingDecision", {
    description: "Whether a failed lane stops scheduling or continues because it is explicitly imprecise.",
  })
);

/**
 * Scheduling decision recorded when a GitHub-check lane turns red.
 *
 * @see {@link GateRedSchedulingDecision} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateRedSchedulingDecision = typeof GateRedSchedulingDecision.Type;

/**
 * Coarse B3 partition applied before evidence-based cost ordering.
 *
 * **Example** (Identify the first partition)
 *
 * ```ts
 * import { GateOrderLaneClass } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderLaneClass.is["policy-preflight"]("policy-preflight")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderLaneClass = LiteralKit(["policy-preflight", "heavy"]).pipe(
  $I.annoteSchema("GateOrderLaneClass", {
    description: "B3 execution partition that keeps policy and preflight gates ahead of heavy work.",
  })
);

/**
 * Coarse B3 partition applied before evidence-based cost ordering.
 *
 * @see {@link GateOrderLaneClass} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderLaneClass = typeof GateOrderLaneClass.Type;

/**
 * Evidence-backed scheduling inputs for one local proof gate.
 *
 * **Details**
 *
 * `costP50Seconds` is the A1 nearest-rank P50. `redProbability` is the lane's
 * share of A1 attempts with a reconstructable first actionable failure.
 *
 * **Gotchas**
 *
 * `redProbability` is a first-red share, not P(red): an A1 actionable-lane
 * count over the 832 reconstructable first failures, while the counts span the
 * 1610 red attempts. It is a rank weight; the field name stays frozen at
 * `gate-order/v1`.
 *
 * **Example** (Describe a cheap precise gate)
 *
 * ```ts
 * import { GateOrderSeedRow } from "@beep/repo-cli/commands/Quality"
 *
 * const row = GateOrderSeedRow.make({
 *   costP50Seconds: 2,
 *   durationBasis: "A1 local wrapper proxy.",
 *   durationPointer: "/localWrapperLanes/15/p50DurationMs",
 *   firstRedBasis: "Exact A1 actionable-lane row divided by 832.",
 *   firstRedPointer: "/firstFailure/actionableLaneMix/8",
 *   laneClass: "policy-preflight",
 *   laneClassBasis: "SPEC B3 policy/preflight partition.",
 *   laneId: "fallow:audit",
 *   precision: "precise",
 *   precisionBasis: "No environment-only or indirect A4 attribution.",
 *   redProbability: 0.05649
 * })
 * console.log(row.laneId) // "fallow:audit"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderSeedRow extends S.Opaque<GateOrderSeedRow, { readonly brand: unique symbol }>()(
  S.Struct({
    laneId: S.NonEmptyString,
    laneClass: GateOrderLaneClass,
    laneClassBasis: S.NonEmptyString,
    costP50Seconds: S.Finite.check(S.isGreaterThanOrEqualTo(0)),
    redProbability: S.Finite.check(S.isBetween({ minimum: 0, maximum: 1 })),
    precision: GatePrecisionClass,
    durationBasis: S.NonEmptyString,
    durationPointer: S.NonEmptyString,
    firstRedBasis: S.NonEmptyString,
    firstRedPointer: S.NonEmptyString,
    precisionBasis: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("GateOrderSeedRow", {
      description: "A1 cost and first-red evidence plus A4 precision attribution for one local proof gate.",
    })
  )
) {}

/**
 * Versioned gate-order seed consumed by the Yeet wave planner.
 *
 * **Example** (Build an empty seed)
 *
 * ```ts
 * import { GateOrderSeed } from "@beep/repo-cli/commands/Quality"
 *
 * const seed = GateOrderSeed.make({
 *   firstFailurePopulation: 832,
 *   lanes: [],
 *   measurementAsOf: "2026-09-03T06:29:38.367Z",
 *   schemaVersion: "gate-order/v1",
 *   sourcePath: "packages/tooling/tool/cli/test/fixtures/economics.json"
 * })
 * console.log(seed.schemaVersion) // "gate-order/v1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderSeed extends S.Opaque<GateOrderSeed, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("gate-order/v1"),
    sourcePath: S.NonEmptyString,
    measurementAsOf: S.NonEmptyString,
    firstFailurePopulation: S.Int.check(S.isGreaterThan(0)),
    lanes: S.Array(GateOrderSeedRow),
  }).pipe(
    $I.annoteSchema("GateOrderSeed", {
      description: "Versioned A1 and A4 evidence used to order the local Yeet pre-push lane set.",
    })
  )
) {}

/**
 * **Details**
 *
 * `gate-order-lexicographic/v1` is B3's key over the seed: seeded lanes first,
 * `policy-preflight` before `heavy`, A1 cost P50 ascending, A1 first-red share
 * descending, `precise` before `imprecise`, then declaration index (TTC ruling
 * 76). Any change of key, sequence or direction is a new literal.
 *
 * **Example** (Recognize the shipped rule)
 *
 * ```ts
 * import { GateOrderRule } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderRule.is["gate-order-lexicographic/v1"]("gate-order-lexicographic/v1")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderRule = LiteralKit(["gate-order-lexicographic/v1"]).pipe(
  $I.annoteSchema("GateOrderRule", {
    description: "Named D1 ordering rule over the gate-order seed (ruling 76).",
  })
);

/**
 * @see {@link GateOrderRule} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderRule = typeof GateOrderRule.Type;

/**
 * **Details**
 *
 * The six literals name the six comparison components of the wave order, in
 * comparison order.
 *
 * **Example** (List the key components)
 *
 * ```ts
 * import { GateOrderSortKey } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderSortKey.literals[0]) // "seeded"
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderSortKey = LiteralKit([
  "seeded",
  "lane-class",
  "cost-p50",
  "first-red-share",
  "precision",
  "declaration-index",
]).pipe(
  $I.annoteSchema("GateOrderSortKey", {
    description: "Component of the D1 key that separated a lane from its predecessor.",
  })
);

/**
 * @see {@link GateOrderSortKey} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderSortKey = typeof GateOrderSortKey.Type;

/**
 * **Gotchas**
 *
 * The only scope is the full pre-push tier on a non-main branch; on `main`
 * the plan drops `quality:changeset-status`.
 *
 * **Example** (Recognize the non-main pre-push scope)
 *
 * ```ts
 * import { GateOrderHandoffScope } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderHandoffScope.is["pre-push:non-main"]("pre-push:non-main")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderHandoffScope = LiteralKit(["pre-push:non-main"]).pipe(
  $I.annoteSchema("GateOrderHandoffScope", {
    description: "Plan the handoff order covers: the full pre-push tier on a non-main branch.",
  })
);

/**
 * @see {@link GateOrderHandoffScope} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderHandoffScope = typeof GateOrderHandoffScope.Type;

/**
 * **Details**
 *
 * `hosted-lane-row` and `local-wrapper-row` address one A1 duration row;
 * `hosted-lane-array` is the external-run sentinel `/hosted/laneRows`;
 * `first-failure-row` addresses one A1 actionable-lane count and
 * `first-failure-absent` is the no-exact-row sentinel
 * `/firstFailure/actionableLaneMix`.
 *
 * **Example** (Recognize a duration row pointer kind)
 *
 * ```ts
 * import { GateOrderPointerKind } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderPointerKind.is["hosted-lane-row"]("hosted-lane-row")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderPointerKind = LiteralKit([
  "hosted-lane-row",
  "hosted-lane-array",
  "local-wrapper-row",
  "first-failure-row",
  "first-failure-absent",
]).pipe(
  $I.annoteSchema("GateOrderPointerKind", {
    description: "Closed set of JSON pointer shapes a gate-order seed row may carry.",
  })
);

/**
 * @see {@link GateOrderPointerKind} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderPointerKind = typeof GateOrderPointerKind.Type;

// Anchored, non-global (stateless `exec`), no leading zeros; tried in this order, first match wins.
const GATE_ORDER_POINTER_SHAPES: ReadonlyArray<readonly [GateOrderPointerKind, RegExp]> = [
  ["hosted-lane-row", /^\/hosted\/laneRows\/(0|[1-9]\d*)\/p50DurationMs$/],
  ["hosted-lane-array", /^\/hosted\/laneRows$/],
  ["local-wrapper-row", /^\/localWrapperLanes\/(0|[1-9]\d*)\/p50DurationMs$/],
  ["first-failure-row", /^\/firstFailure\/actionableLaneMix\/(0|[1-9]\d*)$/],
  ["first-failure-absent", /^\/firstFailure\/actionableLaneMix$/],
];

/**
 * Classify a gate-order seed JSON pointer into its closed pointer kind.
 *
 * **Details**
 *
 * The index is `Some` for the three row kinds and `None` for
 * `hosted-lane-array` and `first-failure-absent`, which carry no index.
 *
 * **Gotchas**
 *
 * `None` means the pointer has an unknown shape; callers report it as a
 * finding and never guess.
 *
 * **Example** (Classify a hosted duration pointer)
 *
 * ```ts
 * import { classifyGateOrderPointer } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const kind = classifyGateOrderPointer("/hosted/laneRows/7/p50DurationMs")
 * console.log(O.map(kind, ([pointerKind]) => pointerKind)) // Option.some("hosted-lane-row")
 * ```
 *
 * @param pointer - JSON pointer string from a seed row.
 * @returns The pointer kind and optional array index, or `None` for an unknown shape.
 * @category utilities
 * @since 0.0.0
 */
export const classifyGateOrderPointer = (
  pointer: string
): O.Option<readonly [GateOrderPointerKind, O.Option<number>]> =>
  A.findFirst(GATE_ORDER_POINTER_SHAPES, ([kind, shape]) =>
    O.map(O.fromNullishOr(shape.exec(pointer)), (match) => [kind, O.map(O.fromNullishOr(match[1]), Number)] as const)
  );

/**
 * **Details**
 *
 * `a1-lane-row` is the A1 row of the lane's own hosted context, `a1-proxy-row`
 * a group aggregate or wrapper row shared with siblings, and `external-run` a
 * named run outside A1 behind the `/hosted/laneRows` sentinel.
 *
 * **Gotchas**
 *
 * An `external-run` cost is not checked against A1.
 *
 * **Example** (Recognize a proxy cost basis)
 *
 * ```ts
 * import { GateOrderCostBasis } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderCostBasis.is["a1-proxy-row"]("a1-proxy-row")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderCostBasis = LiteralKit(["a1-lane-row", "a1-proxy-row", "external-run"]).pipe(
  $I.annoteSchema("GateOrderCostBasis", {
    description:
      "Where a seeded lane's cost comes from: its own A1 row, a shared A1 group or wrapper row, or a named run outside A1.",
  })
);

/**
 * @see {@link GateOrderCostBasis} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderCostBasis = typeof GateOrderCostBasis.Type;

/**
 * **Details**
 *
 * Coverage kinds (`unseeded-lane`, `orphan-seed-row`, `cost-basis-unmapped`,
 * `lane-class-wave-mismatch`) compare the seed with the declared plan; the
 * pointer kinds compare seed rows with the resolved A1 values; the population
 * and measurement kinds compare the seed's globals with the A1 document.
 *
 * **Example** (Recognize a coverage finding)
 *
 * ```ts
 * import { GateOrderSeedFindingKind } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderSeedFindingKind.is["unseeded-lane"]("unseeded-lane")) // true
 * ```
 *
 * @category policies
 * @since 0.0.0
 */
export const GateOrderSeedFindingKind = LiteralKit([
  "pointer-shape-unknown",
  "duration-unresolved",
  "duration-mismatch",
  "duration-source-mismatch",
  "duration-source-ambiguous",
  "red-unresolved",
  "red-mismatch",
  "red-lane-mismatch",
  "absent-red-nonzero",
  "population-mismatch",
  "red-attempts-mismatch",
  "measurement-mismatch",
  "unseeded-lane",
  "orphan-seed-row",
  "cost-basis-unmapped",
  "lane-class-wave-mismatch",
]).pipe(
  $I.annoteSchema("GateOrderSeedFindingKind", {
    description: "Kinds of disagreement between the gate-order seed, the plan and the pinned A1 document.",
  })
);

/**
 * @see {@link GateOrderSeedFindingKind} for the runtime schema and literal helpers.
 * @category policies
 * @since 0.0.0
 */
export type GateOrderSeedFindingKind = typeof GateOrderSeedFindingKind.Type;

const A1DurationMs = S.Int.check(S.isGreaterThanOrEqualTo(0));

/**
 * **Details**
 *
 * Decodes only the fields seed pointers resolve: hosted lane rows, local
 * wrapper rows and the first-failure populations. Excess keys are stripped,
 * and `verification-economics/v1` itself stays owned by the A1 script.
 *
 * **Example** (Build a minimal source view)
 *
 * ```ts
 * import { EconomicsSeedSourceView } from "@beep/repo-cli/commands/Quality"
 *
 * const view = EconomicsSeedSourceView.make({
 *   schemaVersion: "verification-economics/v1",
 *   measurementAsOf: "2026-09-03T06:29:38.367Z",
 *   hosted: { laneRows: [{ context: "Repo Sanity", p50DurationMs: 183000, p95DurationMs: 307000 }] },
 *   localWrapperLanes: [],
 *   firstFailure: { attemptsWithReconstructableOuterFailure: 832, redAttempts: 1610, actionableLaneMix: [] }
 * })
 * console.log(view.hosted.laneRows.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EconomicsSeedSourceView extends S.Opaque<EconomicsSeedSourceView, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("verification-economics/v1"),
    measurementAsOf: S.NonEmptyString,
    hosted: S.Struct({
      laneRows: S.Array(
        S.Struct({ context: S.NonEmptyString, p50DurationMs: A1DurationMs, p95DurationMs: A1DurationMs })
      ),
    }),
    localWrapperLanes: S.Array(
      S.Struct({ id: S.NonEmptyString, p50DurationMs: A1DurationMs, p95DurationMs: A1DurationMs })
    ),
    firstFailure: S.Struct({
      attemptsWithReconstructableOuterFailure: S.Int.check(S.isGreaterThan(0)),
      redAttempts: S.Int.check(S.isGreaterThan(0)),
      actionableLaneMix: S.Array(
        S.Struct({ lane: S.NonEmptyString, attempts: S.Int.check(S.isGreaterThanOrEqualTo(0)) })
      ),
    }),
  }).pipe(
    $I.annoteSchema("EconomicsSeedSourceView", {
      description: "The subset of the A1 economics document the gate-order seed points into.",
    })
  )
) {}

/**
 * JSON-string codec for {@link EconomicsSeedSourceView}.
 *
 * **Example** (Decode the committed A1 document)
 *
 * ```ts
 * import { EconomicsSeedSourceViewJson } from "@beep/repo-cli/commands/Quality"
 *
 * const decode = (text: string) => EconomicsSeedSourceViewJson.decode(text)
 * console.log(typeof decode) // "function"
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const EconomicsSeedSourceViewJson = JsonStringCodec(EconomicsSeedSourceView);

/**
 * **Details**
 *
 * `sourceKey` is the A1 hosted `context` or local wrapper `id` the seed row's
 * `durationPointer` must resolve to; it is `None` exactly for `external-run`.
 *
 * **Example** (Name a lane's own A1 row)
 *
 * ```ts
 * import { GateOrderCostSource } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const source = GateOrderCostSource.make({ laneId: "quality:lint", costBasis: "a1-lane-row", sourceKey: O.some("Lint") })
 * console.log(source.costBasis) // "a1-lane-row"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderCostSource extends S.Opaque<GateOrderCostSource, { readonly brand: unique symbol }>()(
  S.Struct({
    laneId: S.NonEmptyString,
    costBasis: GateOrderCostBasis,
    sourceKey: S.OptionFromNullOr(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("GateOrderCostSource", {
      description: "The A1 row, by context or wrapper id, a seeded lane's cost P50 is read from, and why.",
    })
  )
) {}

/**
 * **Details**
 *
 * `expected` and `actual` are in the pointer's unit: milliseconds, a count or
 * a population. `detail` names the expected and resolved row or lane key.
 *
 * **Example** (Report an unseeded lane)
 *
 * ```ts
 * import { GateOrderSeedFinding } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const finding = GateOrderSeedFinding.make({
 *   kind: "unseeded-lane",
 *   laneId: O.some("quality:security"),
 *   pointer: O.none(),
 *   expected: O.none(),
 *   actual: O.none(),
 *   detail: O.none()
 * })
 * console.log(finding.kind) // "unseeded-lane"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderSeedFinding extends S.Opaque<GateOrderSeedFinding, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: GateOrderSeedFindingKind,
    laneId: S.OptionFromNullOr(S.NonEmptyString),
    pointer: S.OptionFromNullOr(S.NonEmptyString),
    expected: S.OptionFromNullOr(S.Finite),
    actual: S.OptionFromNullOr(S.Finite),
    detail: S.OptionFromNullOr(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("GateOrderSeedFinding", {
      description: "One disagreement between the gate-order seed, the declared plan and the pinned A1 document.",
    })
  )
) {}

/**
 * **Details**
 *
 * `firstFailurePopulation` is A1's
 * `attemptsWithReconstructableOuterFailure` (832), the denominator of every
 * seed first-red share; `firstFailureRedAttempts` is A1's `redAttempts`
 * (1610), the population the share numerators are counted over.
 *
 * **Example** (Describe the pinned A1 baseline)
 *
 * ```ts
 * import { GateOrderHandoffSource } from "@beep/repo-cli/commands/Quality"
 * import { CacheEvidenceReference } from "@beep/repo-configs/cache"
 * import { Sha256Hex } from "@beep/schema/Sha256"
 *
 * const source = GateOrderHandoffSource.make({
 *   reference: CacheEvidenceReference.make({
 *     path: "packages/tooling/tool/cli/test/fixtures/economics.json",
 *     sha256: Sha256Hex.make("37e854ef859c00e4930cb1b23cfba5989a2947c121a9f0bc88c30e2fc2785230")
 *   }),
 *   schemaVersion: "verification-economics/v1",
 *   measurementAsOf: "2026-09-03T06:29:38.367Z",
 *   firstFailurePopulation: 832,
 *   firstFailureRedAttempts: 1610
 * })
 * console.log(source.firstFailureRedAttempts) // 1610
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderHandoffSource extends S.Opaque<GateOrderHandoffSource, { readonly brand: unique symbol }>()(
  S.Struct({
    reference: CacheEvidenceReference,
    schemaVersion: S.tag("verification-economics/v1"),
    measurementAsOf: S.NonEmptyString,
    firstFailurePopulation: S.Int.check(S.isGreaterThan(0)),
    firstFailureRedAttempts: S.Int.check(S.isGreaterThan(0)),
  }).pipe(
    $I.annoteSchema("GateOrderHandoffSource", {
      description: "The pinned A1 document the handoff's seed was verified against.",
    })
  )
) {}

/**
 * **Details**
 *
 * `rank` is the 0-based execution position; `decidedBy` is the key component
 * that separated the lane from its predecessor and is `None` exactly at rank
 * 0. The lane's seed row is the `seed.lanes` entry with the same `laneId`,
 * looked up by id and never by index. Durations are the resolved A1 row's P50
 * and P95 in milliseconds; they and `durationSourceKey` are `None` exactly for
 * an `external-run` cost basis. `firstRedSourceLane` is the resolved A1
 * actionable-lane key and is `Some` exactly when the seed row points at an
 * exact `actionableLaneMix` row.
 *
 * **Example** (Describe the first lane)
 *
 * ```ts
 * import { GateOrderHandoffLane } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const lane = GateOrderHandoffLane.make({
 *   rank: 0,
 *   laneId: "fallow:audit",
 *   declarationIndex: 25,
 *   decidedBy: O.none(),
 *   redScheduling: "stop-after-red",
 *   costBasis: "a1-proxy-row",
 *   durationSourceKey: O.some("advisory:01-fallow-feedback"),
 *   durationP50Ms: O.some(1863),
 *   durationP95Ms: O.some(2978),
 *   firstRedSourceLane: O.some("fallow:audit")
 * })
 * console.log(lane.rank) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderHandoffLane extends S.Opaque<GateOrderHandoffLane, { readonly brand: unique symbol }>()(
  S.Struct({
    rank: S.Int.check(S.isGreaterThanOrEqualTo(0)),
    laneId: S.NonEmptyString,
    declarationIndex: S.Int.check(S.isGreaterThanOrEqualTo(0)),
    decidedBy: S.OptionFromNullOr(GateOrderSortKey),
    redScheduling: GateRedSchedulingDecision,
    costBasis: GateOrderCostBasis,
    durationSourceKey: S.OptionFromNullOr(S.NonEmptyString),
    durationP50Ms: S.OptionFromNullOr(S.Int),
    durationP95Ms: S.OptionFromNullOr(S.Int),
    firstRedSourceLane: S.OptionFromNullOr(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("GateOrderHandoffLane", {
      description: "One lane of the D1 pre-push order with the key that placed it and its resolved A1 sources.",
    })
  )
) {}

const issueUnless = (holds: boolean, path: ReadonlyArray<PropertyKey>, issue: string) =>
  holds ? O.none() : O.some({ path, issue });

const GateOrderHandoffCoherence = S.makeFilter(
  (value: {
    readonly source: GateOrderHandoffSource;
    readonly seed: GateOrderSeed;
    readonly lanes: ReadonlyArray<GateOrderHandoffLane>;
  }) => {
    const laneIds = HashSet.fromIterable(A.map(value.lanes, (lane) => lane.laneId));
    const seedIds = HashSet.fromIterable(A.map(value.seed.lanes, (row) => row.laneId));
    const declarationIndexes = HashSet.fromIterable(A.map(value.lanes, (lane) => lane.declarationIndex));
    const seedRows = HashMap.fromIterable(A.map(value.seed.lanes, (row) => [row.laneId, row] as const));
    const isExternal = (lane: GateOrderHandoffLane) => GateOrderCostBasis.is["external-run"](lane.costBasis);
    const hasExactFirstRed = (lane: GateOrderHandoffLane) =>
      O.exists(
        O.flatMap(HashMap.get(seedRows, lane.laneId), (row) => classifyGateOrderPointer(row.firstRedPointer)),
        ([kind]) => kind === "first-failure-row"
      );
    return A.getSomes([
      issueUnless(
        A.every(value.lanes, (lane, index) => lane.rank === index),
        ["lanes"],
        "Lane ranks must be 0..n-1 in array order."
      ),
      issueUnless(HashSet.size(laneIds) === value.lanes.length, ["lanes"], "Lane ids must be unique."),
      issueUnless(
        HashSet.size(declarationIndexes) === value.lanes.length,
        ["lanes"],
        "Declaration indexes must be unique."
      ),
      issueUnless(
        A.every(value.lanes, (lane) => O.isNone(lane.decidedBy) === (lane.rank === 0)),
        ["lanes"],
        "decidedBy is None exactly at rank 0."
      ),
      issueUnless(
        A.every(value.lanes, (lane) => O.isNone(lane.durationSourceKey) === isExternal(lane)),
        ["lanes"],
        "A lane has no resolved A1 duration row exactly when its cost basis is external-run."
      ),
      issueUnless(
        HashSet.size(seedIds) === value.seed.lanes.length && Equal.equals(laneIds, seedIds),
        ["seed", "lanes"],
        "Every lane has exactly one seed row by laneId and every seed row names a lane."
      ),
      issueUnless(
        A.every(
          value.lanes,
          (lane) =>
            O.isNone(lane.durationP50Ms) === isExternal(lane) && O.isNone(lane.durationP95Ms) === isExternal(lane)
        ),
        ["lanes"],
        "A lane has no resolved A1 P50 or P95 exactly when its cost basis is external-run."
      ),
      issueUnless(
        A.every(value.lanes, (lane) => O.isSome(lane.firstRedSourceLane) === hasExactFirstRed(lane)),
        ["lanes"],
        "A lane carries a resolved A1 first-red lane exactly when its seed row points at an exact actionableLaneMix row."
      ),
      issueUnless(
        value.source.measurementAsOf === value.seed.measurementAsOf,
        ["source", "measurementAsOf"],
        "The source and the seed carry the same A1 measurementAsOf."
      ),
      issueUnless(
        value.source.firstFailurePopulation === value.seed.firstFailurePopulation,
        ["source", "firstFailurePopulation"],
        "The source and the seed carry the same first-failure population."
      ),
      issueUnless(
        value.source.reference.path === value.seed.sourcePath,
        ["source", "reference", "path"],
        "The source reference names the file the seed's pointers resolve in."
      ),
    ]);
  },
  $I.annote("GateOrderHandoffCoherence", {
    title: "Gate-order handoff coherence",
    description:
      "Ranks, ids, deciding keys, resolved-source presence, source-seed agreement and the seed-to-lane bijection of a gate-order handoff.",
  })
);

/**
 * **Details**
 *
 * The document carries the `gate-order/v1` seed verbatim, the named order
 * rule, the pinned A1 source and the lanes in execution order. Its committed
 * bytes are two-space pretty JSON plus a trailing newline, written only by the
 * repo-cli gate-order fixture's file snapshot.
 *
 * **Gotchas**
 *
 * - A seed row's `redProbability` is an A1 actionable-lane count over the 832
 *   reconstructable first failures while the counts span 1610 red attempts:
 *   it is a rank weight, not P(red).
 * - Precision never decides an adjacency on today's seed; it sets
 *   `redScheduling`.
 * - `scope` is non-main only.
 * - An `external-run` lane's cost is not checked against A1.
 * - {@link GateOrderHandoffJson} encodes compact JSON, never the committed bytes.
 *
 * **Example** (Read the handoff schema version)
 *
 * ```ts
 * import { GateOrderHandoff } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(GateOrderHandoff.fields.schemaVersion.schema.literal) // "gate-order-handoff/v1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GateOrderHandoff extends S.Class<GateOrderHandoff, { readonly brand: unique symbol }>(
  $I`GateOrderHandoff`
)(
  S.Struct({
    schemaVersion: S.tag("gate-order-handoff/v1"),
    scope: GateOrderHandoffScope,
    orderRule: GateOrderRule,
    source: GateOrderHandoffSource,
    seed: GateOrderSeed,
    lanes: S.Array(GateOrderHandoffLane),
  }).pipe(S.check(GateOrderHandoffCoherence)),
  $I.annote("GateOrderHandoff", {
    description: "SPEC D1 handoff: the A1/A4 gate-order seed, its pinned source, and the pre-push order it produces.",
  })
) {}

/**
 * JSON-string codec for {@link GateOrderHandoff}.
 *
 * **Gotchas**
 *
 * The codec builds `S.fromJsonString` with no options, so its encode is compact
 * JSON and never produces the committed two-space bytes.
 *
 * **Example** (Decode handoff text)
 *
 * ```ts
 * import { GateOrderHandoffJson } from "@beep/repo-cli/commands/Quality"
 *
 * const decode = (text: string) => GateOrderHandoffJson.decode(text)
 * console.log(typeof decode) // "function"
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const GateOrderHandoffJson = JsonStringCodec(GateOrderHandoff);

const OptionalGateOrderSeedRow = GateOrderSeedRow.pipe(
  S.OptionFromOptionalKey,
  S.withConstructorDefault(EffectRuntime.succeedNone)
);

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
    orderEstimate: OptionalGateOrderSeedRow,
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
const OptionalGateRedSchedulingDecision = GateRedSchedulingDecision.pipe(
  S.OptionFromOptionalKey,
  S.withConstructorDefault(EffectRuntime.succeedNone)
);
const NullableLaneInputDigest = S.OptionFromNullOr(S.String).pipe(
  S.withConstructorDefault(EffectRuntime.succeedNone),
  S.withDecodingDefaultKey(EffectRuntime.succeed(null))
);
const laneInputPackagesDefault = A.empty<string>();
const LaneInputPackages = S.Array(S.String).pipe(
  S.withConstructorDefault(EffectRuntime.succeed(laneInputPackagesDefault)),
  S.withDecodingDefaultType(EffectRuntime.succeed(laneInputPackagesDefault))
);
const laneInputsCacheableDefault = false;
const LaneInputsCacheable = S.Boolean.pipe(
  S.withConstructorDefault(EffectRuntime.succeed(laneInputsCacheableDefault)),
  S.withDecodingDefaultType(EffectRuntime.succeed(laneInputsCacheableDefault))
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
 * `inputPackages` is the lane's package scope: the sorted, deduped workspace
 * names of the Turbo tasks its input digest folds, with root tasks (`//#…`)
 * contributing nothing. It is observation data, never part of the reuse key
 * (time-to-certainty ruling 68); the proof ledger's changed-package tripwire
 * intersects it with the attempt's changed packages. A failed lane resolves
 * its digest and scope like a passed one (ruling 72). A lane that resolved no
 * Turbo digest — undeclared inputs, no lane ledger — carries an empty scope,
 * and both the constructor and a decode of a report written before the field
 * existed default it to empty.
 *
 * `inputsCacheable` is true when the lane's digest folds at least one Turbo
 * task and Turbo's resolved definition caches every one of them. The tripwire
 * reads it (time-to-certainty ruling 69's lock): a lane that is not cacheable
 * has no Turbo contract covering the root files it reads, so any change trips
 * it. It is observation data, never part of the reuse key, and both the
 * constructor and a decode of an older report default it to `false`.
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
 *   inputPackages: ["@beep/repo-cli"],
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
    inputPackages: LaneInputPackages,
    inputsCacheable: LaneInputsCacheable,
    redSchedulingDecision: OptionalGateRedSchedulingDecision,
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
