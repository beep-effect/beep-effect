/**
 * Package Bun MCP servers with DuckDB native bindings as Claude Desktop
 * `.mcpb` bundles.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Process boundary for bundled servers.
 *
 * @category utilities
 */
export * from "./McpbKit.entrypoint.ts"
/**
 * Typed failures produced while packaging.
 *
 * @category errors
 */
export * from "./McpbKit.errors.ts"
/**
 * Targets and the per-app packaging spec.
 *
 * @category models
 */
export * from "./McpbKit.models.ts"
/**
 * The packaging command and per-target settings.
 *
 * @category constructors
 */
export * from "./McpbKit.package.ts"
