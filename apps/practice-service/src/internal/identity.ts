/**
 * Private identity for @beep/practice-service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives practice-service identifiers without loading the package registry.
 *
 * **Example** (Identify PracticeServiceCommandError)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $PracticeServiceId } from "./identity.ts"
 *
 * const id = $PracticeServiceId.create("Errors")
 * strictEqual(id.make("PracticeServiceCommandError"), "@beep/practice-service/Errors/PracticeServiceCommandError")
 * ```
 *
 * @category configuration
 */
export const $PracticeServiceId = /*#__PURE__*/ $BeepId.create("practice-service")
