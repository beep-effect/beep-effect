/**
 * Package identity for the xdg package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives xdg identifiers without loading the workspace registry.
 *
 * **Example** (Identify AbsolutePath)
 *
 * ```ts
 * import { $XdgId } from "./XdgId.ts"
 *
 * const id = $XdgId.create("Absolute")
 * console.log(id.make("AbsolutePath"))
 * // "@beep/xdg/Absolute/AbsolutePath"
 * ```
 *
 * @category configuration
 */
export const $XdgId = /*#__PURE__*/ $BeepId.create("xdg")
