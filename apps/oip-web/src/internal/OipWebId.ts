/**
 * Schema identity for oip-web.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives oip-web identifiers without loading the workspace registry.
 *
 * **Example** (Identify ContactSubmission)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("oip-web").create("contact/ContactSubmission.model")
 * console.log(id.make("ContactSubmission"))
 * // "@beep/oip-web/contact/ContactSubmission.model/ContactSubmission"
 * ```
 *
 * @category configuration
 */
export const $OipWebId = /*#__PURE__*/ $BeepId.create("oip-web")
