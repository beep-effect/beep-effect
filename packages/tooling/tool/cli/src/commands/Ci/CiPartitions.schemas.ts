/**
 * Schemas for rebalancing the hosted Test Unit partitions from measured green-main timings.
 *
 * **Details**
 *
 * Two kinds of Test Unit partition exist. A *sharded* partition runs one Vitest `--shard` slice
 * of a single package; its job divides the package's test files during the run, by the file times
 * saved in `vitest.timings.json`. A *bin* partition runs whole packages three at a time; its weight
 * is the serial sum of its packages' measured walls. `beep ci partitions rebalance` measures both
 * from green `main` runs and judges them against the budgets below, which hold every job's median
 * at the 3:30 target.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { CiLanePartitionId } from "./CiLanePartitions.ts";

const $I = $RepoCliId.create("commands/Ci/CiPartitions.schemas");

/**
 * Serial package-wall budget of one Test Unit bin, in seconds.
 *
 * **Details**
 *
 * A bin runs its packages three at a time, after its setup and dependency builds. Bins of 241 to
 * 272 s took 164 s at the median and 230 s at most over 24 pull request runs in December 2026. A
 * cautious estimate adds 40 s for every further 100 s of serial sum, so 360 s keeps the median at
 * 3:30.
 *
 * **Example** (Judge a bin weight)
 *
 * ```ts import.meta.vitest name="Judge a bin weight"
 * import { CI_UNIT_BIN_SERIAL_BUDGET_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * 275 <= CI_UNIT_BIN_SERIAL_BUDGET_SECONDS // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_UNIT_BIN_SERIAL_BUDGET_SECONDS = 360;

/**
 * Measured wall from which a Test Unit bin package is listed in its bin's `startFirst`, in seconds.
 *
 * **Details**
 *
 * A bin starts its `startFirst` packages before the rest, heaviest first, so none of them runs
 * alone at the end of the three-at-a-time schedule. Below 30 s the order no longer moves a body by
 * more than a package's own start-up, and a short list keeps the table readable.
 *
 * **Example** (Decide whether a package leads its bin)
 *
 * ```ts
 * import { CI_UNIT_BIN_START_FIRST_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(309 >= CI_UNIT_BIN_START_FIRST_SECONDS) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_UNIT_BIN_START_FIRST_SECONDS = 30;

/**
 * A package's saved test file timings, read and written as `vitest.timings.json`.
 *
 * **Details**
 *
 * `fileMilliseconds` is keyed by package-relative path. A stale entry or a missing one changes how
 * even the shards are, never which files run ({@link divideTestFiles}).
 *
 * **Example** (Describe two timed files)
 *
 * ```ts import.meta.vitest name="Describe two timed files"
 * import { VitestFileTimings } from "@beep/repo-cli/commands/Ci"
 *
 * const timings = VitestFileTimings.make({
 *   sourceRun: 42554761567,
 *   sourceCommit: "b80e11050714191c6d0ff58e8371e9d4c3f17880",
 *   fileMilliseconds: { "test/a.test.ts": 1200, "test/b.test.ts": 800 },
 * })
 * timings.fileMilliseconds["test/a.test.ts"] // => 1200
 * ```
 *
 * @see {@link divideTestFiles} for how the shards use the timings.
 * @category models
 * @since 0.0.0
 */
export class VitestFileTimings extends S.Opaque<VitestFileTimings, { readonly brand: unique symbol }>()(
  S.Struct({
    sourceRun: S.Finite,
    sourceCommit: S.String,
    fileMilliseconds: S.Record(S.String, S.Finite),
  }).pipe(
    $I.annoteSchema("VitestFileTimings", {
      description: "Saved test file durations of one package and the newest of the green runs they were measured in.",
    })
  )
) {}

/**
 * Stable name of the sharded Test Unit family.
 *
 * **Example** (Recognize a family)
 *
 * ```ts
 * import { CiShardedPartitionFamily } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiShardedPartitionFamily.is["repo-cli"]("repo-cli")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiShardedPartitionFamily = LiteralKit(["repo-cli"]).pipe(
  $I.annoteSchema("CiShardedPartitionFamily", {
    description: "Partition id prefix of one sharded Test Unit package.",
  })
);

/**
 * Stable name of one sharded Test Unit family.
 *
 * **Example** (Type a family)
 *
 * ```ts
 * import type { CiShardedPartitionFamily } from "@beep/repo-cli/commands/Ci"
 *
 * const family: CiShardedPartitionFamily = "repo-cli"
 * console.log(family)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiShardedPartitionFamily = typeof CiShardedPartitionFamily.Type;

/**
 * Where one sharded family's package and saved timings live, and how much a shard may hold.
 *
 * **Details**
 *
 * `fileBudgetSeconds` is the most measured file time one shard may hold. In December 2026 the
 * repo-cli shards held 134 to 142 s each, on three Vitest workers. Over about 29 pull request runs
 * the fastest shard took 162 s at the median and the slowest 211 s, so 130 s is what fits a 3:30
 * job.
 *
 * **Example** (Describe the repo-cli family)
 *
 * ```ts import.meta.vitest name="Describe the repo-cli family"
 * import { CiShardedPartitionSource } from "@beep/repo-cli/commands/Ci"
 *
 * const source = CiShardedPartitionSource.make({
 *   family: "repo-cli",
 *   packageName: "@beep/repo-cli",
 *   packagePath: "packages/tooling/tool/cli",
 *   timingsPath: "packages/tooling/tool/cli/vitest.timings.json",
 *   fileBudgetSeconds: 130,
 * })
 * source.timingsPath // => "packages/tooling/tool/cli/vitest.timings.json"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiShardedPartitionSource extends S.Opaque<CiShardedPartitionSource, { readonly brand: unique symbol }>()(
  S.Struct({
    family: CiShardedPartitionFamily,
    packageName: S.String,
    packagePath: S.String,
    timingsPath: S.String,
    fileBudgetSeconds: S.Finite,
  }).pipe(
    $I.annoteSchema("CiShardedPartitionSource", {
      description: "Package, saved timings path and per-shard file budget of one sharded Test Unit family.",
    })
  )
) {}

/**
 * The sharded Test Unit families and their saved timings.
 *
 * **Example** (List the timing files)
 *
 * ```ts
 * import { CI_SHARDED_PARTITION_SOURCES } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 *
 * console.log(A.map(CI_SHARDED_PARTITION_SOURCES, (source) => source.timingsPath))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_SHARDED_PARTITION_SOURCES: ReadonlyArray<CiShardedPartitionSource> = [
  CiShardedPartitionSource.make({
    family: "repo-cli",
    packageName: "@beep/repo-cli",
    packagePath: "packages/tooling/tool/cli",
    timingsPath: "packages/tooling/tool/cli/vitest.timings.json",
    fileBudgetSeconds: 130,
  }),
];

/**
 * **Example** (Record a file timing)
 *
 * ```ts
 * import { CiPartitionFileTiming } from "@beep/repo-cli/commands/Ci"
 *
 * const timing = CiPartitionFileTiming.make({
 *   partitionId: "repo-cli-4",
 *   file: "test/coverage-artifacts.test.ts",
 *   milliseconds: 234039,
 * })
 * console.log(timing.milliseconds)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPartitionFileTiming extends S.Opaque<CiPartitionFileTiming, { readonly brand: unique symbol }>()(
  S.Struct({
    partitionId: CiLanePartitionId,
    file: S.String,
    milliseconds: S.Finite,
  }).pipe(
    $I.annoteSchema("CiPartitionFileTiming", {
      description: "Measured duration of one test file in one hosted Test Unit shard.",
    })
  )
) {}

/**
 * **Example** (Record a package timing)
 *
 * ```ts
 * import { CiPartitionPackageTiming } from "@beep/repo-cli/commands/Ci"
 *
 * const timing = CiPartitionPackageTiming.make({
 *   partitionId: "unit-c",
 *   packagePath: "packages/law-practice/domain",
 *   seconds: 252.72,
 * })
 * console.log(timing.seconds)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPartitionPackageTiming extends S.Opaque<CiPartitionPackageTiming, { readonly brand: unique symbol }>()(
  S.Struct({
    partitionId: CiLanePartitionId,
    packagePath: S.String,
    seconds: S.Finite,
  }).pipe(
    $I.annoteSchema("CiPartitionPackageTiming", {
      description: "Measured Vitest wall of one package in one hosted Test Unit bin.",
    })
  )
) {}

/**
 * Every Test Unit measurement collected from one green hosted run.
 *
 * **Example** (Describe an empty collection)
 *
 * ```ts
 * import { CiPartitionRunTimings } from "@beep/repo-cli/commands/Ci"
 *
 * const timings = CiPartitionRunTimings.make({ runId: 1, headSha: "abc", files: [], packages: [] })
 * console.log(timings.files.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPartitionRunTimings extends S.Opaque<CiPartitionRunTimings, { readonly brand: unique symbol }>()(
  S.Struct({
    runId: S.Finite,
    headSha: S.String,
    files: S.Array(CiPartitionFileTiming),
    packages: S.Array(CiPartitionPackageTiming),
  }).pipe(
    $I.annoteSchema("CiPartitionRunTimings", {
      description: "Per-file and per-package Test Unit measurements of one green hosted run.",
    })
  )
) {}

/**
 * **Example** (An empty parse)
 *
 * ```ts
 * import { ParsedHostedTestUnitLog } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ParsedHostedTestUnitLog.make({ files: [], packages: [] }).files.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ParsedHostedTestUnitLog extends S.Opaque<ParsedHostedTestUnitLog, { readonly brand: unique symbol }>()(
  S.Struct({
    files: S.Array(CiPartitionFileTiming),
    packages: S.Array(CiPartitionPackageTiming),
  }).pipe(
    $I.annoteSchema("ParsedHostedTestUnitLog", {
      description: "File and package timings parsed from one hosted Test Unit job log.",
    })
  )
) {}

/**
 * How one partition stands against its budget.
 *
 * **Example** (Recognize a passing status)
 *
 * ```ts
 * import { CiPartitionBudgetStatus } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiPartitionBudgetStatus.is.within("within")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiPartitionBudgetStatus = LiteralKit(["within", "over"]).pipe(
  $I.annoteSchema("CiPartitionBudgetStatus", {
    description: "Budget verdict of one hosted Test Unit partition.",
  })
);

/**
 * **Example** (Type a verdict)
 *
 * ```ts
 * import type { CiPartitionBudgetStatus } from "@beep/repo-cli/commands/Ci"
 *
 * const status: CiPartitionBudgetStatus = "within"
 * console.log(status)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiPartitionBudgetStatus = typeof CiPartitionBudgetStatus.Type;

/**
 * One partition's row in a rebalance report.
 *
 * **Example** (Build a passing row)
 *
 * ```ts
 * import { CiPartitionBudgetRow } from "@beep/repo-cli/commands/Ci"
 *
 * const row = CiPartitionBudgetRow.make({
 *   partitionId: "law-practice",
 *   estimatedSeconds: 388.3,
 *   budgetSeconds: 480,
 *   status: "within",
 * })
 * console.log(row.status)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPartitionBudgetRow extends S.Opaque<CiPartitionBudgetRow, { readonly brand: unique symbol }>()(
  S.Struct({
    partitionId: CiLanePartitionId,
    estimatedSeconds: S.Finite,
    budgetSeconds: S.Finite,
    status: CiPartitionBudgetStatus,
  }).pipe(
    $I.annoteSchema("CiPartitionBudgetRow", {
      description: "Estimate, budget and verdict of one hosted Test Unit partition.",
    })
  )
) {}

/**
 * The outcome of a rebalance check: one row per Test Unit partition plus advisory warnings.
 *
 * **Example** (Describe an empty report)
 *
 * ```ts
 * import { CiPartitionRebalanceReport } from "@beep/repo-cli/commands/Ci"
 *
 * const report = CiPartitionRebalanceReport.make({ rows: [], warnings: [] })
 * console.log(report.rows.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPartitionRebalanceReport extends S.Opaque<
  CiPartitionRebalanceReport,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    rows: S.Array(CiPartitionBudgetRow),
    warnings: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("CiPartitionRebalanceReport", {
      description: "Budget rows and advisory warnings of one Test Unit partition check.",
    })
  )
) {}
