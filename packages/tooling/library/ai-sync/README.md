# @beep/ai-sync

Schema-first AI agent configuration schemas, source metadata, and drift checks.

## Surface

- Effect Schema models for source metadata, drift reports, and typed
  `AiSyncError` failures.
- Schemas for the Codex and Claude Code configs, MCP JSON, SKILL.md
  frontmatter, `skills-lock/v2`, and the model catalog.
- Tier-1 generated artifacts under `src/_generated`, including committed
  source hashes for strict drift checks.
- Native repo-config validation plus safety-policy checks for both
  `.codex/config.toml` and `.claude/settings.json` during package and root
  checks.

## Usage

```ts
import { CodexConfig, CodexMcpServer } from "@beep/ai-sync"

const config = CodexConfig.make({
  mcp_servers: {
    local: CodexMcpServer.make({ command: "node", args: ["server.js"] }),
  },
})

console.log(config.mcp_servers?.local?.command)
```

## Development

```bash
bun run generate
bun run check
bun run test
bun run drift --strict
bun run validate -- --repo-root ../../../.. --config .codex/config.toml
```

`check` stays offline and validates the committed generated artifact set plus
the current checkout's Codex and Claude configs through their native schemas
and repository safety policies. Codex is pinned to `on-request` approvals with
`workspace-write` sandboxing, disabled sandbox network access, and no additional
writable roots. Claude requires an explicit `default` permission mode, and
every Bash allow entry must belong to the exact 53-value
repository grant domain. That domain retains named read-only GitHub queries and
the intentional Yeet publication commands; direct Git pushes, broad `gh`,
shell-wrapper, and Codex execution families require approval. Claude's deny rules must also
exactly cover the current 19-value destructive-operation domain, including
force-push, admin-merge, repository-deletion, and protected-file guards.
`validate` checks one requested config through its native schema. `drift --strict`
may fetch upstream Tier-1 sources and compare committed content hashes. `generate`
and `refresh` fetch pinned Tier-1 sources and rewrite generated artifacts.

## License

MIT

## Contributor boundaries

- Do not model closed-source native shapes by guesswork.
- Keep package-local `check` offline. Use `drift --strict` for network checks.
