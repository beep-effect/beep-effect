/**
 * Package identity for the libpff driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives libpff identifiers without loading the workspace registry.
 *
 * **Example** (Identify LibpffError)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("libpff").create("Libpff.errors")
 * console.log(id.make("LibpffError"))
 * // "@beep/libpff/Libpff.errors/LibpffError"
 * ```
 *
 * @category configuration
 */
export const $LibpffId = /*#__PURE__*/ $BeepId.create("libpff")
