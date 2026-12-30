/**
 * Package identity for the uspto driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives uspto identifiers without loading the workspace registry.
 *
 * **Example** (Identify Uspto)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("uspto").create("Uspto.service")
 * console.log(id.make("Uspto"))
 * // "@beep/uspto/Uspto.service/Uspto"
 * ```
 *
 * @category configuration
 */
export const $UsptoId = /*#__PURE__*/ $BeepId.create("uspto")
