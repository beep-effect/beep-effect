/**
 * Schema identity for beep-effect-web.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives beep-effect-web identifiers without loading the workspace registry.
 *
 * **Example** (Identify PublicOrigin)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("beep-effect-web").create("PublicOrigin")
 * console.log(id.make("PublicOrigin"))
 * // "@beep/beep-effect-web/PublicOrigin/PublicOrigin"
 * ```
 *
 * @category configuration
 */
export const $BeepEffectWebId = /*#__PURE__*/ $BeepId.create("beep-effect-web")
