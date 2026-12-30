/**
 * Package identity for JSONL schemas and errors.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Builds JSONL identifiers directly from the root without loading the package registry.
 *
 * **Example** (Derive the parsed line identifier)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("jsonl").create("Line").make("ParsedLine"))
 * // "@beep/jsonl/Line/ParsedLine"
 * ```
 *
 * @category configuration
 */
export const $JsonlId = /*#__PURE__*/ $BeepId.create("jsonl")
