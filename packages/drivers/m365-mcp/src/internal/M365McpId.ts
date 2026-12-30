/**
 * Package identity for the m365-mcp driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives m365-mcp identifiers without loading the workspace registry.
 *
 * **Example** (Identify M365McpServerConfig)
 *
 * ```ts
 * import { $M365McpId } from "./M365McpId.ts"
 *
 * const id = $M365McpId.create("OutboxServer")
 * console.log(id.make("M365McpServerConfig"))
 * // "@beep/m365-mcp/OutboxServer/M365McpServerConfig"
 * ```
 *
 * @category configuration
 */
export const $M365McpId = /*#__PURE__*/ $BeepId.create("m365-mcp")
