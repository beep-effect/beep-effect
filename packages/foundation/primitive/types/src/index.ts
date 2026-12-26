/**
 * Shared utility types for the beep platform.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * **Example** (Brand non-empty string type)
 *
 * ```ts
 * import type { TString } from "@beep/types"
 *
 * type Name = TString.NonEmpty<"Entity">
 *
 * const name: Name = "Entity"
 * console.log(name)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export type * as TString from "./TString.types.ts";
