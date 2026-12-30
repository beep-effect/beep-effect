/**
 * Package identity for the mcpb-kit package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives mcpb-kit identifiers without loading the workspace registry.
 *
 * **Example** (Identify McpbPackageFailure)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("mcpb-kit").create("McpbKit.errors")
 * console.log(id.make("McpbPackageFailure"))
 * // "@beep/mcpb-kit/McpbKit.errors/McpbPackageFailure"
 * ```
 *
 * @category configuration
 */
export const $McpbKitId = /*#__PURE__*/ $BeepId.create("mcpb-kit")
