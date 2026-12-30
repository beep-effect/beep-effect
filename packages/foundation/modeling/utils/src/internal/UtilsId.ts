/**
 * Package identity for the utils package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives utils identifiers without loading the workspace registry.
 *
 * **Example** (Identify UnstubbedAccess)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("utils").create("TestDouble")
 * console.log(id.make("UnstubbedAccess"))
 * // "@beep/utils/TestDouble/UnstubbedAccess"
 * ```
 *
 * @category configuration
 */
export const $UtilsId = /*#__PURE__*/ $BeepId.create("utils")
