/**
 * Package identity for the infra-cost-controls package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives infra-cost-controls identifiers without loading the workspace registry.
 *
 * **Example** (Identify AccountId)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $InfraCostControlsId } from "./InfraCostControlsId.ts"
 *
 * const id = $InfraCostControlsId.create("Config")
 * strictEqual(
 *   id.make("AccountId"),
 *   "@beep/infra-cost-controls/Config/AccountId"
 * )
 * ```
 *
 * @category configuration
 */
export const $InfraCostControlsId = /*#__PURE__*/ $BeepId.create("infra-cost-controls")
