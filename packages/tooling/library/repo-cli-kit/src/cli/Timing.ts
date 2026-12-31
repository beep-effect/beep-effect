/**
 * Shared time, duration, and text-bounding helpers for repo-cli command
 * adapters, among them `timestampIso`, `durationMsSince`, `errorMessage`,
 * `boundedText` and `firstLine`.
 *
 * **Details**
 *
 * No existing `@beep/utils` or `@beep/repo-utils` export covered these: the
 * closest match is the `P.hasProperty("message")` refinement chain, which
 * {@link errorMessage} composes but does not replace (it adds the
 * caller-supplied fallback).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as DateTime from "effect/DateTime"
import { dual } from "effect/Function"

import { P, Str } from "@beep/utils"

/**
 * Current wall-clock instant formatted as an ISO-8601 string.
 *
 * - Result — The current instant in ISO-8601 form.
 *
 * **Example** (ISO string ends with Z)
 *
 * ```ts
 * import { timestampIso } from "@beep/repo-cli-kit/cli/Timing"
 *
 * console.log(timestampIso().endsWith("Z"))
 * ```
 *
 * @category utilities
 */
export const timestampIso = (): string => DateTime.formatIso(DateTime.nowUnsafe())

/**
 * Milliseconds elapsed since a high-resolution start mark, floored at zero.
 *
 * - `startedAtMs` — A prior `globalThis.performance.now()` reading.
 * - Result — The non-negative rounded elapsed milliseconds.
 *
 * **Example** (Non-negative elapsed milliseconds)
 *
 * ```ts
 * import { durationMsSince } from "@beep/repo-cli-kit/cli/Timing"
 *
 * console.log(durationMsSince(globalThis.performance.now()) >= 0)
 * ```
 *
 * @category utilities
 */
export const durationMsSince = (startedAtMs: number): number =>
  Math.max(0, Math.round(globalThis.performance.now() - startedAtMs))

/**
 * First physical line of a multi-line value, trimmed of surrounding whitespace.
 *
 * - `value` — The text whose first line is extracted.
 * - Result — The trimmed first line, or the trimmed whole value when unsplit.
 *
 * **Example** (Trimmed first line extraction)
 *
 * ```ts
 * import { firstLine } from "@beep/repo-cli-kit/cli/Timing"
 *
 * console.log(firstLine("  export const x = 1\nconst y = 2"))
 * ```
 *
 * @category formatting
 */
export const firstLine = (value: string): string => {
  const [line] = Str.split(/\r?\n/)(value)
  return Str.trim(line ?? value)
}

/**
 * Truncate text to a maximum length, appending an ellipsis when it overflows.
 *
 * - `value` — The text to bound.
 * - `maxLength` — The inclusive maximum output length.
 * - Result — The original value when within bounds, otherwise an ellipsized slice.
 *
 * **Example** (Truncate text with ellipsis)
 *
 * ```ts
 * import { boundedText } from "@beep/repo-cli-kit/cli/Timing"
 *
 * console.log(boundedText("abcdefghij", 6))
 * console.log(boundedText(6)("abcdefghij"))
 * ```
 *
 * @category formatting
 */
export const boundedText: {
  (value: string, maxLength: number): string
  (maxLength: number): (value: string) => string
} = dual(2, (value: string, maxLength: number): string =>
  value.length <= maxLength ? value : `${Str.slice(0, maxLength - 3)(value)}...`
)

/**
 * Extract a human-readable message from an unknown error, falling back to a
 * caller-supplied default when no `message` string is present.
 *
 * - `error` — The caught unknown value.
 * - `fallback` — The message used when `error` has no string `message`.
 * - Result — The error's `message` when available, otherwise `fallback`.
 *
 * **Example** (Error message with fallback)
 *
 * ```ts
 * import { errorMessage } from "@beep/repo-cli-kit/cli/Timing"
 *
 * console.log(errorMessage(new Error("boom"), "Unknown failure."))
 * console.log(errorMessage("Unknown failure.")(42))
 * ```
 *
 * @category errors
 */
export const errorMessage: {
  (error: unknown, fallback: string): string
  (fallback: string): (error: unknown) => string
} = dual(2, (error: unknown, fallback: string): string =>
  P.isObject(error) && P.hasProperty(error, "message") && P.isString(error.message) ? error.message : fallback
)
