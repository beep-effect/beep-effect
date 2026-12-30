/**
 * Package identity for MCP Kit schemas and errors.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Builds MCP Kit identifiers directly from the root without loading the package registry.
 *
 * **Example** (Derive the client options identifier)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("mcp-kit").create("client").make("McpClientOptions"))
 * // "@beep/mcp-kit/client/McpClientOptions"
 * ```
 *
 * @category configuration
 */
export const $McpKitId = /*#__PURE__*/ $BeepId.create("mcp-kit")
