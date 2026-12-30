/**
 * Package identity for the pglite driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives pglite identifiers without loading the workspace registry.
 *
 * **Example** (Identify PgliteError)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("pglite").create("Pglite.errors")
 * console.log(id.make("PgliteError"))
 * // "@beep/pglite/Pglite.errors/PgliteError"
 * ```
 *
 * @category configuration
 */
export const $PgliteId = /*#__PURE__*/ $BeepId.create("pglite")
