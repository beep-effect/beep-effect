/**
 * Scalar boundary codecs for live admission memory-controller readings.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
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
