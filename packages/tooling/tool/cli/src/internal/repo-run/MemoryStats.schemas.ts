/**
 * Scalar boundary codecs for live admission memory-controller readings.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as EffectRuntime from "effect/Effect";
import * as S from "effect/Schema";
import { RunScopeCgroupPath } from "./RunScope.schemas.ts";

const $I = $RepoCliId.create("internal/repo-run/MemoryStats.schemas");

/**
 * **Example** (Decode a controller reading)
 *
 * ```ts
 * import { CgroupBytes } from "./MemoryStats.schemas.ts"
 * import * as S from "effect/Schema"
 * import * as O from "effect/Option"
 * console.log(O.isSome(S.decodeUnknownOption(CgroupBytes)("4096"))) // true
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export const CgroupBytes = S.NumberFromString.pipe(
  S.check(S.isInt(), S.isGreaterThanOrEqualTo(0)),
  $I.annoteSchema("CgroupBytes", {
    description: "Non-negative integral memory-controller byte count.",
  })
);

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export type CgroupBytes = typeof CgroupBytes.Type;

/**
 * One finite ancestor memory ceiling and its currently unconsumed capacity.
 *
 * **Example** (Record a live controller reading)
 *
 * ```ts
 * import { CgroupMemoryBudget } from "./MemoryStats.schemas.ts"
 * const budget = CgroupMemoryBudget.make({ path: "/worker", ceilingGib: 32, availableGib: 20 })
 * console.log(budget.availableGib) // 20
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CgroupMemoryBudget extends S.Opaque<CgroupMemoryBudget, { readonly brand: unique symbol }>()(
  S.Struct({ path: RunScopeCgroupPath, ceilingGib: S.Finite, availableGib: S.Finite }).pipe(
    $I.annoteSchema("CgroupMemoryBudget", {
      description: "Finite memory ceiling and live availability of one cgroup ancestor.",
    })
  )
) {}

/**
 * The `anon` and `file` byte counts of one cgroup's `memory.stat` at one instant.
 *
 * **Example** (Record one controller sample)
 *
 * ```ts
 * import { CgroupMemoryReading } from "./MemoryStats.schemas.ts"
 * const reading = CgroupMemoryReading.make({ anonBytes: 4096, fileBytes: 8192 })
 * console.log(reading.anonBytes) // 4096
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CgroupMemoryReading extends S.Opaque<CgroupMemoryReading, { readonly brand: unique symbol }>()(
  S.Struct({
    anonBytes: S.Int.check(S.isGreaterThanOrEqualTo(0)),
    fileBytes: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  }).pipe(
    $I.annoteSchema("CgroupMemoryReading", {
      description: "Anonymous and file-backed bytes one cgroup's memory.stat reports at one sample.",
    })
  )
) {}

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
      agent_pool_cpus: S.optionalKey(QualityPositiveWidth).pipe(S.catchDecoding(() => EffectRuntime.succeedNone)),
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
