/**
 * Package identity for the m365 driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives m365 identifiers without loading the workspace registry.
 *
 * **Example** (Identify GraphAttachment)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("m365").create("M365.schemas")
 * console.log(id.make("GraphAttachment"))
 * // "@beep/m365/M365.schemas/GraphAttachment"
 * ```
 *
 * @category configuration
 */
export const $M365Id = /*#__PURE__*/ $BeepId.create("m365")
