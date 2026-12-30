/**
 * Package identity for the hubspot driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives hubspot identifiers without loading the workspace registry.
 *
 * **Example** (Identify HubSpot)
 *
 * ```ts
 * import { $HubspotId } from "./HubspotId.ts"
 *
 * const id = $HubspotId.create("HubSpot.service")
 * console.log(id.make("HubSpot"))
 * // "@beep/hubspot/HubSpot.service/HubSpot"
 * ```
 *
 * @category configuration
 */
export const $HubspotId = /*#__PURE__*/ $BeepId.create("hubspot")
