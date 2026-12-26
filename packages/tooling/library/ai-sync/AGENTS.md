# @beep/ai-sync Agent Guide

Schema-first AI agent configuration schemas, source metadata, and drift checks
for repo-facing AI coding agent configuration. A tooling library — not a CLI
package, file fanout tool, or agent runtime controller.

| Surface | Key exports | Notes |
| --- | --- | --- |
| schemas | `CodexConfig`, `ClaudeMcpJson`, `ClaudeSettings`, `AgentSkillFrontmatter`, `AgentInstructionDocument` | native and shared V1 config schemas |
| metadata | `TIER_ONE_SOURCES`, `GENERATED_TIER_ONE_SOURCE_METADATA` | source pins, committed Tier-1 hashes |
| drift | `checkGeneratedArtifacts`, `checkStrictDrift`, `checkSourceDriftWithFetcher` | local offline and strict network drift checks |
| validation | `validateRepoConfig`, `validateRepoSafetyPolicy`, `validateDogfoodConfig`, `validateDogfoodConfigs`, `validateCurrentCheckoutDogfood`, `validateCurrentCheckoutDogfoodConfigs` | native config validation plus Codex-and-Claude repository safety checks with typed `AiSyncError` failures |

## Laws
- Do not model closed-source native shapes by guesswork.
- Keep package-local `check` offline. Use `drift --strict` for network checks.

## Commands
- `bun run --cwd packages/tooling/library/ai-sync check`
- `bun run --cwd packages/tooling/library/ai-sync generate`
- `bun run --cwd packages/tooling/library/ai-sync drift --strict`
