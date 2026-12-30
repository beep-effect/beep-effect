/**
 * Private identity for @beep/practice-kg-mcp.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives practice-kg-mcp identifiers without loading the package registry.
 *
 * **Example** (Identify SmokeFailure)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $PracticeKgMcpId } from "./identity.ts"
 *
 * const id = $PracticeKgMcpId.create("PracticeKgMcp.errors")
 * strictEqual(id.make("SmokeFailure"), "@beep/practice-kg-mcp/PracticeKgMcp.errors/SmokeFailure")
 * ```
 *
 * @category configuration
 */
export const $PracticeKgMcpId = /*#__PURE__*/ $BeepId.create("practice-kg-mcp")
