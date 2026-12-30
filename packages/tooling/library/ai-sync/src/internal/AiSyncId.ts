/**
 * Private identity for @beep/ai-sync.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives ai-sync identifiers without loading the package registry.
 *
 * **Example** (Identify AiSyncAgentId)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $AiSyncId } from "./AiSyncId.ts"
 *
 * const id = $AiSyncId.create("models")
 * strictEqual(id.make("AiSyncAgentId"), "@beep/ai-sync/models/AiSyncAgentId")
 * ```
 *
 * @category configuration
 */
export const $AiSyncId = /*#__PURE__*/ $BeepId.create("ai-sync")
