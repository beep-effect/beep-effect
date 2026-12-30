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
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("hubspot").create("HubSpot.service")
 * console.log(id.make("HubSpot"))
 * // "@beep/hubspot/HubSpot.service/HubSpot"
 * ```
 *
 * @category configuration
 */
export const $HubspotId = /*#__PURE__*/ $BeepId.create("hubspot")
