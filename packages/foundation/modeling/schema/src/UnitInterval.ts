/**
 * UnitInterval - value object for a real number in the closed unit interval [0, 1].
 *
 * **Details**
 *
 * A branded type constrained to `0 <= x <= 1` — the canonical, domain-agnostic
 * shape for probabilities, confidences, ratios, and normalized scores. Uses
 * `Schema.brand` for compile-time type safety. Slices give it a semantic name at
 * the point of use (e.g. epistemic re-exports it as `Confidence`).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import { $SchemaId } from "./internal/SchemaId.ts";

const $I = $SchemaId.create("UnitInterval");

/**
 * **Example** (Decode unit interval value)
 *
 * ```ts import.meta.vitest name="Decode unit interval value"
 * import * as S from "effect/Schema"
 * import { UnitInterval } from "@beep/schema/UnitInterval"
 *
 * const value = S.decodeUnknownSync(UnitInterval)(0.92)
 * value // => 0.92
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const UnitInterval = S.Finite.check(
  S.makeFilterGroup([S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(1)])
).pipe(
  S.brand("UnitInterval"),
  $I.annoteSchema("UnitInterval", {
    description:
      "Schema for a real number in the closed unit interval [0, 1] (inclusive).\nThe canonical shape for probabilities, confidences, ratios, and normalized scores.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type UnitInterval = typeof UnitInterval.Type;

/**
 * Type guard for {@link UnitInterval}.
 *
 * **Example** (Check unit interval bounds)
 *
 * ```ts import.meta.vitest name="Check unit interval bounds"
 * import { isUnitInterval } from "@beep/schema/UnitInterval"
 *
 * isUnitInterval(0.5) // => true
 * isUnitInterval(1.5) // => false
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const isUnitInterval = S.is(UnitInterval);
