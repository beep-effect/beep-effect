/**
 * String utility types for `@beep/types`.
 *
 * @since 0.0.0
 * @packageDocumentation
 */

/**
 * Matches any non-empty string at the type level.
 *
 * **Details**
 *
 * Returns `never` when instantiated with an empty string or when an empty string
 * is a subtype of the instantiated type (e.g. `string`, `Uppercase<string>`).
 *
 * **Example** (Non-empty string type filtering)
 *
 * ```ts import.meta.vitest name="Non-empty string type filtering"
 * import type { TString } from "@beep/types"
 *
 * type Hello = TString.NonEmpty<"hello">
 * // "hello"
 *
 * type Empty = TString.NonEmpty<"">
 * // never
 *
 * type NonEmptyExamples = readonly [Hello, Empty]
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export type NonEmpty<T extends string = string> = T extends "" ? never : T;
