/**
 * V1 source map for AI sync.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { AiSyncSourceId, AiSyncSourceMetadata, AiSyncSourceUrl, AiSyncVersionPin } from "./models.ts";

const makeSourceId = (value: string) => AiSyncSourceId.make(value);
const makeSourceUrl = (value: string) => AiSyncSourceUrl.make(value);
const someVersionPin = (value: string) => AiSyncVersionPin.makeOption(value);

/**
 * Tier-1 sources fetched by the generator and strict drift checker.
 *
 * **Example** (Log tier-one sources length)
 *
 * ```ts
 * import { TIER_ONE_SOURCES } from "@beep/ai-sync"
 * console.log(TIER_ONE_SOURCES.length)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TIER_ONE_SOURCES = [
  AiSyncSourceMetadata.make({
    id: makeSourceId("codex-config"),
    agent: "codex",
    domain: "config",
    tier: "tier_1",
    url: makeSourceUrl("https://raw.githubusercontent.com/openai/codex/rust-v0.133.0/codex-rs/core/config.schema.json"),
    versionPin: someVersionPin("rust-v0.133.0"),
    isOfficial: true,
    driftMechanism: "version_and_hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("codex-hooks"),
    agent: "codex",
    domain: "hooks",
    tier: "tier_1",
    url: makeSourceUrl(
      "https://raw.githubusercontent.com/openai/codex/rust-v0.133.0/codex-rs/hooks/schema/generated/session-start.command.input.schema.json"
    ),
    versionPin: someVersionPin("rust-v0.133.0"),
    isOfficial: true,
    driftMechanism: "version_and_hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("mcp-schema"),
    agent: "mcp",
    domain: "protocol",
    tier: "tier_1",
    url: makeSourceUrl(
      "https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/schema/2025-11-25/schema.json"
    ),
    versionPin: someVersionPin("2025-11-25"),
    isOfficial: true,
    driftMechanism: "version_and_hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("acp-schema"),
    agent: "acp",
    domain: "protocol",
    tier: "tier_1",
    url: makeSourceUrl(
      "https://raw.githubusercontent.com/agentclientprotocol/agent-client-protocol/v0.13.3/schema/schema.json"
    ),
    versionPin: someVersionPin("v0.13.3"),
    isOfficial: true,
    driftMechanism: "version_and_hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("claude-code-settings"),
    agent: "claude-code",
    domain: "settings",
    tier: "tier_1",
    url: makeSourceUrl("https://json.schemastore.org/claude-code-settings.json"),
    isOfficial: false,
    driftMechanism: "hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("claude-code-plugin-manifest"),
    agent: "claude-code",
    domain: "plugin-manifest",
    tier: "tier_1",
    url: makeSourceUrl("https://json.schemastore.org/claude-code-plugin-manifest.json"),
    isOfficial: false,
    driftMechanism: "hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("claude-code-marketplace"),
    agent: "claude-code",
    domain: "marketplace",
    tier: "tier_1",
    url: makeSourceUrl("https://json.schemastore.org/claude-code-marketplace.json"),
    isOfficial: false,
    driftMechanism: "hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("rulesync-config"),
    agent: "rulesync",
    domain: "unified-config",
    tier: "tier_1",
    url: makeSourceUrl("https://github.com/dyoshikawa/rulesync/releases/latest/download/config-schema.json"),
    isOfficial: false,
    driftMechanism: "hash",
  }),
  AiSyncSourceMetadata.make({
    id: makeSourceId("rulesync-mcp"),
    agent: "rulesync",
    domain: "mcp-servers",
    tier: "tier_1",
    url: makeSourceUrl("https://github.com/dyoshikawa/rulesync/releases/latest/download/mcp-schema.json"),
    isOfficial: false,
    driftMechanism: "hash",
  }),
] as const;
