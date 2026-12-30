/**
 * Private identity for @beep/oip-web.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives oip-web identifiers without loading the package registry.
 *
 * **Example** (Identify ContactSubmission)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $OipWebId } from "./identity.ts"
 *
 * const id = $OipWebId.create("contact/ContactSubmission.model")
 * strictEqual(id.make("ContactSubmission"), "@beep/oip-web/contact/ContactSubmission.model/ContactSubmission")
 * ```
 *
 * @category configuration
 */
export const $OipWebId = /*#__PURE__*/ $BeepId.create("oip-web")
