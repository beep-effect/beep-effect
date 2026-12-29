# 2026-11-29 — Asking Benjamin in every harness

## Directive

Benjamin settled R14 on 2026-11-29 through Claude Code's `AskUserQuestion`.
For each of the six decisions he chose the agent's recommendation. Use the
harness's native ask tool in the same turn whenever work needs a decision,
answer, approval or sign-in from Benjamin. An unattended worker hands the
question to the interactive orchestrator under **Needs Benjamin**.

| # | Decision | Reason | Reversal |
| --- | --- | --- | --- |
| R14.1 | Ask through the native harness tool with the recommendation first. Use repo `grill-with-docs` for several decisions, or `grilling` where the repo has none. Headless runs and sub-agents hand the question up to the orchestrator. Rejected deciding and flagging, and a sub-agent asking directly. | The dialog captures an explicit answer in the operator-facing session. The orchestrator owns the question and can continue the dependent work after the answer. | Amend the ruling and the canonical block to change who asks and how questions are delivered. |
| R14.2 | Keep the rule in beep-effect. Beep owns the marked block in each supported instruction file and checks for drift. Rejected a workstation sync script and hand edits without a check. | One versioned source lets the same check catch a missed installation or a local edit. | Retire the R14 targets and remove their marked projections. Use the Models journals to restore any earlier file versions that still match the apply hashes. |
| R14.3 | Enable `[features] default_mode_request_user_input = true` in Codex. Require one live Default-mode question before accepting the route. Rejected leaving it off. | Codex usually works in Default mode. The installed flag and prior Plan-mode proof alone establish only prerequisites. | Remove the feature key or set it to `false`. Use Plan mode or an operator-facing host with a confirmed native route. |
| R14.4 | Implement a Stop-hook judge first for Claude Code and Codex, in a separate lane. Rejected a simultaneous rollout to every harness and instructions alone. | Both installed harnesses expose a Stop event that can return feedback. Start with those two before taking on other event and continuation contracts. | Disable the judge registration in each harness and keep the native ask instructions in force. |
| R14.5 | Use a harness-neutral global `~/.agents/skills/grilling/SKILL.md` and repo-scoped `grill-with-docs`. | The interview procedure is portable. The records, vocabulary and authorities it consults belong to the repo. | Restore the previous skill copies and amend the block's skill routing. |
| R14.6 | Attempt sign-in through the 1Password service-account `op` shim and Claude in Chrome, pasting with `op-clip`. If that route cannot complete sign-in, ask Benjamin to run one `op-human` script from `~/.local/share/agent-handoffs/<date>-<task>.sh` and watch its sibling `.status` file. Rejected the browser extension, typed values and session scratchpad scripts. | Clipboard delivery avoids placing typed secrets in transcripts. A durable script gives the operator one command and the agent a result to observe. | Replace the approved sign-in route in the source block and retire any unused handoff scripts. |

## Harness evidence

The 2026-11-29 workstation inspection used installed binaries, bundles, docs and
earlier session records. Package and bundle evidence establishes the tool's
presence. A live interaction is called out where observed.

| Harness | Ask tool | Instruction surface | Evidence |
| --- | --- | --- | --- |
| Claude Code 2.1.332 | `AskUserQuestion` | `~/.claude/CLAUDE.md` | Local `tool_use` events and Benjamin's live R14 answers. The SDK documents the `canUseTool` route for hosted print mode. |
| Codex CLI 0.172.0 | `request_user_input` | `~/.codex/AGENTS.md` | Session record shows a successful Plan-mode call on 2026-11-27. Installed binary rejects `codex exec` calls. With the flag on, Benjamin answered a live Default-mode call in the interactive TUI on 2026-11-30 at 03:32 UTC (session `01a22a83-104e-7770-9f82-6477c623bd77`, `gpt-6.2-sol` medium, `collaboration_mode` `default`). The call and his answer, "Yes, through the dialog (Recommended)", are both in the session record. |
| Grok CLI 1.0.94 | `ask_user_question` | `~/.claude/CLAUDE.md` through Claude compatibility | Shipped configuration and Plan-mode docs, plus the installed binary's noninteractive result. |
| Cursor Agent 2026.11.22 | `AskQuestion` | beep-effect `AGENTS.md` | Installed CLI and worker bundles include the terminal dialog, ACP handler and headless rejection. The root repo file is the available file projection. |
| Junie 26.11.3, build 4171.7 | `ask_user` | `~/.junie/AGENTS.md`, before the Junie mirror marker | Installed JAR's `AskUserAgentAction.getName()` and bundled CLI docs. Junie takes the recommendation first without the label suffix. |
| Antigravity CLI 1.5.20 | `ask_question` | `~/.gemini/GEMINI.md` | Installed `agy` schema, customization docs and bundled automation skill. |
| Gemini CLI | `ask_user` | `~/.gemini/GEMINI.md` | Vendor tool and instruction contracts. The inspected PATH had no standalone executable. |
| OpenCode 2.4.2 | `question` | `~/.config/opencode/AGENTS.md` | Installed binary includes cancellation for noninteractive runs. Vendor tool schema describes the interactive input. |
| T3 Code 0.1.13-fork.20261129.1405 | Active provider's tool | Active provider's instruction file | Installed app bundle contains both the Claude interception and the Codex App Server handler for pending user input. Fresh answer round trips were outside the inspection. |

The Claude and Codex hook contracts, plus their existing repo Stop registrations,
support the first judge lane. The installation inspection established tool presence
for the other listed clients without exercising every mode or delegation path.

## What changed

- The workstation bootstrap put the same marked block in the five home files
  named above. At handoff, the complete Claude file was the exact byte prefix
  of Junie's AGENTS.md, followed by Junie's mirror marker and local section.
- The workstation set `default_mode_request_user_input = true` under
  `[features]` in `~/.codex/config.toml` and installed the neutral global
  `grilling` skill. R14.3's acceptance check passed on 2026-11-30: a live
  Default-mode `request_user_input` call in the interactive Codex TUI reached
  Benjamin's dialog, and his answer returned to the model. The route is accepted.
- The packet owns the [canonical block](../asking-benjamin.block.md). Models
  checks it independently of the operator's model manifest and uses its
  existing journal for writes to the owned range. The repo projection gives
  Cursor the same instructions. The repo `grilling` skill mirrors the global one.
- The Stop-hook judge (R14.4) is installed for Claude Code (`~/.claude/settings.json` `hooks.Stop`) and Codex
  (`~/.codex/hooks.json`), running `hooks/asking-benjamin/asking-judge.sh` under each home. It passes a turn that
  asked through the native tool, a continued turn (`stop_hook_active`) and a known headless run (`codex exec`,
  Claude print and SDK entrypoints; T3 Code's `t3-code` entrypoint is judged). Otherwise it sends only the last
  assistant message to `gpt-6-luna` through the local CLIProxyAPI (10 s, about 400 tokens), and fails open on any
  error. Proof: 19 of 19 staged fixtures matched their expected verdicts against the live proxy. The installed Claude
  hook blocked a prose "Decision for you" with "Ask Benjamin with AskUserQuestion instead: ...", and passed a clean
  report and a continued turn. Not yet seen: a full block, ask and stop cycle in a live interactive session.
- `op-clip` (R14.6) offers the value through `~/.local/bin/op-clip-offer`, a `wl-clipboard-rs` 0.9.4 data-control
  source that adds `x-kde-passwordManagerHint: secret`. A plain `wl-copy` offer had been saved by Plasma's Klipper
  into its history (`~/.local/share/klipper/history3.sqlite`). With the hint, a probe value was pasted and then
  withdrawn, and Klipper kept no copy. A browser Ctrl+V paste is not yet proven.
