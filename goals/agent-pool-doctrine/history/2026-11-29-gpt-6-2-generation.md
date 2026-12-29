# 2026-11-29 — Codex pins move to the GPT-6.2 generation

## Directive

Operator ruling of 2026-11-29, given to the workstation orchestrator session after the 2026-11-27
Codex default change was found to have only partly landed.
It amends the [2026-10-18 record](./2026-10-18-codex-claude-fallback.md), the
[2026-10-14 routing refresh](./2026-10-14-routing-refresh.md) (R2, R3) and the
[2026-10-01 policy](./2026-10-01-fallback-chains.md); every other rule there stands, including
the unsupervised-children ruling [R12](./2026-11-08-unsupervised-children.md).

Operator request, as relayed: the GPT-6.1 models are old, and every model guidance and routing
instruction on this workstation must use the GPT-6.2 generation.

| # | Decision | Reason | Reversal |
| --- | --- | --- | --- |
| R13 | Codex pins move to the GPT-6.2 generation. `codex.heavy` (codex-cli, codex-plugin, proxy-workflow, jetbrains-codex) and `codex.plan` bind `gpt-6.2-sol` medium, effective 2026-11-27 (the date `~/.codex/config.toml` and `~/.config/beep/models.yaml` moved). The `review.panel` Codex seat binds `gpt-6.2-astra` xhigh, effective 2026-11-29. `gpt-6.1-sol` and `gpt-6-astra` join the superseded list. Both chains keep their shape; only the Codex step's model changes. Efforts are unchanged (Sol medium, Astra xhigh). | The Codex catalog now labels both old pins "Previous generation" and ranks `gpt-6.2-sol` and `gpt-6.2-astra` first and second. Both new ids passed live probes through `codex exec` and the proxy. Keeping a previous-generation pin after the catalog moves is the drift R2 already ruled out for `gpt-6-sol`. | Set the `codex.heavy`, `codex.plan` and Codex `review.panel` bindings back to `gpt-6.1-sol` medium and `gpt-6-astra` xhigh, remove both ids from the superseded list, re-adopt, and strike this row. |

Unchanged: `gpt-6.1-terra` stays as listed (no 6.2 Terra exists); `gpt-6-luna` stays the
lightweight route (the only Luna in the catalog); Venice ids stay on `venice/openai-gpt-61-sol`
(Venice offers no 6.2 id); `gpt-image-*` is out of scope. Historical reports and provenance
keep the models they recorded, so the dated `gpt-6.1-sol` and `gpt-6-astra` mentions in earlier
history files, research, reports, ledgers and fixtures stay as written.

## Chains after this record

| Originator | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| Codex | `gpt-6.2-sol` medium via the approved Codex route | `cursor-agent --model claude-opus-5-5-medium` | grok-build `grok -m grok-4.7 --effort medium` | — |
| Claude Code | `claude-opus-5-5` medium child | Codex `gpt-6.2-sol` medium via the approved Codex route | `cursor-agent --model claude-opus-5-5-medium` | grok-build `grok -m grok-4.7 --effort medium` |

Review panel: `gpt-6.2-astra` xhigh (Codex), `claude-fable-5-1` xhigh (Claude Code),
`grok-4.7` xhigh (Grok CLI).

## Evidence

Codex catalog (`codex debug models`, 2026-11-29), slug, display name, description and priority
(GPT rows of interest; the hidden `gpt-reserve` at priority 4 and the legacy 5.6 rows are omitted):

| Slug | Display name | Description | Priority |
| --- | --- | --- | --- |
| `gpt-6.2-sol` | GPT-6.2-Sol | "Fast, go-to model for coding and everyday work." | 1 |
| `gpt-6.2-astra` | GPT-6.2-Astra | "Our most capable model for complex coding and professional work." | 2 |
| `gpt-6.1-terra` | GPT-6.1 Terra | "Efficient model that excels at visual understanding and computer use." | 3 |
| `gpt-6.1-sol` | GPT-6.1-Sol | "Previous generation model for coding and everyday work." | 5 |
| `gpt-6-astra` | GPT-6-Astra | "Previous generation model for complex coding and professional work." | 6 |
| `gpt-6-sol` | GPT-6-Sol | "Legacy model for coding and everyday work." | 7 |
| `gpt-6-luna` | GPT-6-Luna | "Fast and affordable model for easier tasks." | 8 |

Live probes, 2026-11-29:

- `codex exec --model gpt-6.2-astra` answered `ASTRA62-OK`.
- CLIProxyAPI `gpt-6.2-astra(xhigh)` answered OK.
- CLIProxyAPI `gpt-6.2-sol(medium)` answered OK.
- `junie list-models` lists `gpt-6.2-sol` ("GPT-6.2 Sol") and `gpt-6.2-astra` ("GPT-6.2 Astra"),
  so the Junie bundled catalogue sentence in the runbook names the 6.2 ids.

## How the drift surfaced

On 2026-11-27 the Codex default moved to `gpt-6.2-sol`: `~/.codex/config.toml` `model` and the
five `codex.heavy`/`codex.plan` bindings in `~/.config/beep/models.yaml` changed. The migration
stopped there. The manifest as left on 2026-11-27 (backup `models.yaml.bak-20261129-gpt62`)
still bound `review.panel` × `codex-cli` to `gpt-6-astra` and did not list `gpt-6.1-sol` as
superseded, and the rendered targets were not re-adopted: the repository `AGENTS.md` still
carried `gpt-6.1-sol` in eight places (its prose and the generated volume-pools block), the
runbook's generated table matched, and the Junie mirror `~/.junie/AGENTS.md` still carried
`gpt-6.1-sol` nineteen times. `beep models check` reported those generated targets as stale
against the manifest, which exposed the partial migration.

After the 2026-11-29 manifest and mirror adoption, `beep models check` reported no stale
generated block. Two repo literals were still stale at that check (`Yeet/internal/Provenance.ts`
and `Yeet/internal/Resume.ts`, JSDoc model examples bound to the `codex.heavy` binding) and are
handled by this migration's package lane. The remaining findings are home targets this ruling
does not cover (`~/.claude/settings.json` and `~/.grok/config.toml` effort values, and `~/.zshrc`
lines the check cannot parse).

## What changed

- Workstation (outside the repository): `~/.config/beep/models.yaml` (`review.panel` Codex seat,
  superseded list), `~/.claude/CLAUDE.md`, `~/.claude/rules/working-style.md`,
  `~/.codex/AGENTS.md`, `~/.junie/AGENTS.md`, `~/.local/bin/update-{t3code,fluxer}-source`, and
  CLIProxyAPI's `DANKSTATION.md`.
- `AGENTS.md`: the generated volume-pools block, and the Volume pools prose and Codex CLI and
  plugin pins.
- `docs/runbooks/agent-pools.md`: the generated table and superseded line; the chain table,
  defaults paragraph, `review.panel` members, chain-symmetry sentence, Opus rate-limit remedy and
  failure-signature row, Junie bundled catalogue sentence, and the Codex lane recipe and its pins
  (the 2026-10-01 verification note stays, dated, beside the 2026-11-29 re-verification).
- `docs/runbooks/codex-security.md` and `docs/runbooks/performance-audit-loop.md` (the November
  audit's third reviewer seat, noted as moved from GPT-6.1 Sol).
- Skills: `orchestrate` (delegation pins and the "GPT 6 Sol" shorthand), `delete-comment`
  (example Codex classifier route), `remote-development-agents` (brief and job recipe).
- Packet: `SPEC.md` decision log and current-state lines, `GOAL.md` Outcome, `README.md` Mission
  and read-first list.
