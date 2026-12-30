/**
 * Package identity for the text package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives text identifiers without loading the workspace registry.
 *
 * **Example** (Identify Anchored)
 *
 * ```ts
 * import { $TextId } from "./TextId.ts"
 *
 * const id = $TextId.create("Occurrence")
 * console.log(id.make("Anchored"))
 * // "@beep/text/Occurrence/Anchored"
 * ```
 *
 * @category configuration
 */
export const $TextId = /*#__PURE__*/ $BeepId.create("text")
