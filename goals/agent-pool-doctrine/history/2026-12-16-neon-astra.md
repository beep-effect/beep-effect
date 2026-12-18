# Neon orchestration and Astra workers, 2026-12-16

Benjamin settled R16 in the AI hub on 2026-12-16. It supersedes the routing order in R11 and the model pins in R13.
R12 and the asking and authority rules in R14 and R15 continue to apply.

| Ruling | Decision | Rationale |
| --- | --- | --- |
| R16.1 | Orchestrate through Antigravity `gemini-pro-orchestrator-neon`, then `gpt-6.3-astra`, then `claude-fable-5-2`, then `claude-opus-5-5`. | Only confirmed quota, availability or unsupported-model failures warrant a change. |
| R16.2 | Delegate bulk work, subagents and proxy Workflow children to `gpt-6.3-astra` medium. Retire `gpt-6.2-sol` and `gpt-6.2-astra`. The AI hub follows this rule too. | Benjamin preferred Astra after evaluating Sol. |
| R16.3 | Assign independent xhigh panel seats to `gpt-6.3-astra`, `claude-fable-5-2` and `grok-4.7`. | Review remains a named task with explicit effort. |
| R16.4 | Direct Claude Code uses `claude-fable-5-2` medium. Native Claude children and the final Claude fallback use `claude-opus-5-5` medium. | Full identifiers avoid alias drift. Claude stays off the proxy. |
| R16.5 | Keep Junie volume, Cursor seats, Grok workers and research, Luna lightweight tasks and opt-in Muse. | Their existing pools remain available for their assigned roles. |
| R16.6 | Keep account checks, pins, substitution limits, asking rules, YubiKey and 1Password in the global core. Move routing details and the projection table to the on-demand model-routing skill. On unrelated work after completion, give a brief handoff and suggest a new thread. “Stay here” overrides this. | Benjamin reported that long sessions and carried context accounted for about 80% of one week's Claude usage. |

## Verification and adoption

T3 Antigravity and `agy models` both identified “Orchestrator (Neon)” as `gemini-pro-orchestrator-neon`.
A headless `agy --model gemini-pro-orchestrator-neon --mode plan -p` probe returned OK.
The separate Gemini 4 Neon entry has its own identifier. The Codex cache reported medium as the Astra default.
The local proxy accepted `gpt-6.3-astra(medium)` on its Messages endpoint and returned OK with model `gpt-6.3-astra`.
The model listing omitted this id during verification, so the successful request is the routing evidence.
On 2026-12-18 the listing included `gpt-6.3-astra` with proxy availability, and `bun run beep models check --json`
reported no findings.

Back up workstation targets before adoption. Use `bun run beep models init --adopt` for the manifest,
`bun run beep models apply --target <id> --write` for native fields and the expected values from
`bun run beep models check --json` for check-only projections. The shared routing table lives in
`~/.claude/skills/model-routing/SKILL.md`. Interactive zsh sources the three literal proxy wrappers from
`~/.config/beep/proxy-wrappers.zsh`, separate from dynamic provider selection.
The [runbook](../../../docs/runbooks/agent-pools.md) carries repository launch instructions.
