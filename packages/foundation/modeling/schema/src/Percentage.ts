/**
 * Percentage - Value object for percentage values (0-100)
 *
 * **Details**
 *
 * A branded type representing a valid percentage value constrained to 0-100.
 * Supports decimal values (e.g., 12.5%, 99.99%).
 * Uses Schema.brand for compile-time type safety.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import { $SchemaId } from "./internal/SchemaId.ts";

const $I = $SchemaId.create("Percentage");

/**
 * **Example** (Decode percentage value)
 *
 * ```ts import.meta.vitest name="Decode percentage value"
 * import * as S from "effect/Schema"
 * import { Percentage } from "@beep/schema/Percentage"
 *
 * const value = S.decodeUnknownSync(Percentage)(75.5)
 * value // => 75.5
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Percentage = S.Finite.check(
  S.makeFilterGroup([S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(100)])
).pipe(
  S.brand("Percentage"),
  $I.annoteSchema("Percentage", {
    description:
      "Schema for a valid percentage value.\nMust be a number between 0 and 100 (inclusive).\nSupports decimal values.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type Percentage = typeof Percentage.Type;

/**
 * Percentage constant for 0%.
 *
 * **Example** (Read the lower bound)
 *
 * ```ts import.meta.vitest name="Read the lower bound"
 * import { ZERO } from "@beep/schema/Percentage"
 *
 * ZERO // => 0
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ZERO: Percentage = Percentage.make(0);
/**
 * Percentage constant for 100%.
 *
 * **Example** (Read the upper bound)
 *
 * ```ts import.meta.vitest name="Read the upper bound"
 * import { HUNDRED } from "@beep/schema/Percentage"
 *
 * HUNDRED // => 100
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const HUNDRED: Percentage = Percentage.make(100);
