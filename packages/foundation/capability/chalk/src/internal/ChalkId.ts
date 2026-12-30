/**
 * Package identity for the chalk package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives chalk identifiers without loading the workspace registry.
 *
 * **Example** (Identify BackgroundColorName)
 *
 * ```ts
 * import { $ChalkId } from "./ChalkId.ts"
 *
 * const id = $ChalkId.create("Domain")
 * console.log(id.make("BackgroundColorName"))
 * // "@beep/chalk/Domain/BackgroundColorName"
 * ```
 *
 * @category configuration
 */
export const $ChalkId = /*#__PURE__*/ $BeepId.create("chalk")
