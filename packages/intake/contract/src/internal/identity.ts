/**
 * Private identity for @beep/intake-contract.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives intake-contract identifiers without loading the package registry.
 *
 * **Example** (Identify IntakeStatus)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $IntakeContractId } from "./identity.ts"
 *
 * const id = $IntakeContractId.create("Docket/IntakeStatus.read")
 * strictEqual(id.make("IntakeStatus"), "@beep/intake-contract/Docket/IntakeStatus.read/IntakeStatus")
 * ```
 *
 * @category configuration
 */
export const $IntakeContractId = /*#__PURE__*/ $BeepId.create("intake-contract")
