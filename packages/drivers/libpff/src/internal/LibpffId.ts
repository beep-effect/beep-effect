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
 * import { $LibpffId } from "./LibpffId.ts"
 *
 * const id = $LibpffId.create("Libpff.errors")
 * console.log(id.make("LibpffError"))
 * // "@beep/libpff/Libpff.errors/LibpffError"
 * ```
 *
 * @category configuration
 */
export const $LibpffId = /*#__PURE__*/ $BeepId.create("libpff")
