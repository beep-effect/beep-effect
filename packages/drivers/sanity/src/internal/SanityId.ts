/**
 * Package identity for the sanity driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives sanity identifiers without loading the workspace registry.
 *
 * **Example** (Identify Sanity)
 *
 * ```ts
 * import { $SanityId } from "./SanityId.ts"
 *
 * const id = $SanityId.create("Sanity.service")
 * console.log(id.make("Sanity"))
 * // "@beep/sanity/Sanity.service/Sanity"
 * ```
 *
 * @category configuration
 */
export const $SanityId = /*#__PURE__*/ $BeepId.create("sanity")
