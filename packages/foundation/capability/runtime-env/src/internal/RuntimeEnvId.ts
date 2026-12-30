/**
 * Package identity for the runtime-env package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives runtime-env identifiers without loading the workspace registry.
 *
 * **Example** (Identify Audience)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("runtime-env").create("Audience")
 * console.log(id.make("Audience"))
 * // "@beep/runtime-env/Audience/Audience"
 * ```
 *
 * @category configuration
 */
export const $RuntimeEnvId = /*#__PURE__*/ $BeepId.create("runtime-env")
