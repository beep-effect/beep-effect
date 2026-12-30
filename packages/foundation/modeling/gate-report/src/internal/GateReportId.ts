/**
 * Package identity for the gate-report package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives gate-report identifiers without loading the workspace registry.
 *
 * **Example** (Identify CauseFoldRule)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("gate-report").create("CauseFold")
 * console.log(id.make("CauseFoldRule"))
 * // "@beep/gate-report/CauseFold/CauseFoldRule"
 * ```
 *
 * @category configuration
 */
export const $GateReportId = /*#__PURE__*/ $BeepId.create("gate-report")
