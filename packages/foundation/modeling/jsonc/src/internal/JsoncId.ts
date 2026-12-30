/**
 * Package identity for the jsonc package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives jsonc identifiers without loading the workspace registry.
 *
 * **Example** (Identify JsoncCanonicalizeError)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("jsonc").create("JsoncFingerprint")
 * console.log(id.make("JsoncCanonicalizeError"))
 * // "@beep/jsonc/JsoncFingerprint/JsoncCanonicalizeError"
 * ```
 *
 * @category configuration
 */
export const $JsoncId = /*#__PURE__*/ $BeepId.create("jsonc")
