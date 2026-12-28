/**
 * Schema-first AI agent configuration schemas, source metadata, and drift checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Drift-check helpers.
 *
 * **Example** (Check generated artifacts)
 *
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Effect from "effect/Effect";
 * import { checkGeneratedArtifacts } from "@beep/ai-sync"
 *
 * const program = checkGeneratedArtifacts().pipe(
 *   Effect.map((report) => report.mode),
 *   Effect.provide(NodeServices.layer)
 * )
 *
 * Effect.runPromise(program).then(console.log)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export * from "./drift.ts";
/**
 * Public data models for source metadata and drift reports.
 *
 * **Example** (Access agent ID enum)
 *
 * ```ts
 * import { AiSyncAgentId } from "@beep/ai-sync"
 * console.log(AiSyncAgentId.Enum.codex)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export * from "./models.ts";
/**
 * Native agent configuration schemas.
 *
 * **Example** (Create Codex MCP config)
 *
 * ```ts
 * import { CodexConfig, CodexMcpServer } from "@beep/ai-sync"
 *
 * const config = CodexConfig.make({
 *   mcp_servers: { local: CodexMcpServer.make({ command: "node" }) }
 * })
 * console.log(config.mcp_servers?.local?.command)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export * from "./schemas.ts";
/**
 * Source-map constants.
 *
 * **Example** (Count the tier-one sources)
 *
 * ```ts
 * import { TIER_ONE_SOURCES } from "@beep/ai-sync"
 * console.log(TIER_ONE_SOURCES.length)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export * from "./source-map.ts";
/**
 * Repo-local validation helpers.
 *
 * **Example** (Validate repository config)
 *
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Effect from "effect/Effect";
 * import { validateRepoConfig } from "@beep/ai-sync"
 *
 * const program = validateRepoConfig({
 *   repoRoot: "/workspace/repo",
 *   config: ".codex/config.toml"
 * }).pipe(
 *   Effect.map((result) => result.schemaId),
 *   Effect.provide(NodeServices.layer)
 * )
 *
 * Effect.runPromise(program).then(console.log)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export * from "./validation.ts";
