---
status: done
---

# Agent Pool Doctrine Spec

## Objective

Bind the pool order and admit the Cursor lane as a measurable second volume pool. Graduated from
the cursor-agent-pool exploration: its [brief](./research/cursor-agent-pool/BRIEF.md) and its
[decisions](./research/cursor-agent-pool/DECISIONS.md) D1–D21, which are the decision log.

The hook pulse adapter (D9, D13, D14, D19), its ledger and the metrics package were deleted on
2026-12-24. Their surfaces, criteria and checks are no longer part of this contract.

## Non-Goals

- Reading Cursor usage programmatically (private endpoints; D17). No scraper, cookie reuse, or client.
- A CLIProxyAPI Cursor executor or any path that makes Cursor a Workflow-child model (D6).
- Cloud Agents API or the self-hosted worker as the volume surface.
- A `.cursor/rules/*.mdc` restating `AGENTS.md`; copied skills; a full agents mirror (D20).
- Any change to how `codex exec` lanes run when the operator opts into one (pins, sandbox,
  `--add-dir`, commit flags stay as the Codex rules state them).
- The picker command (`beep agent-pool pick`).

## Source Hierarchy

1. `AGENTS.md` (repo laws) and `docs/architecture.md`.
2. [`DECISIONS.md`](./research/cursor-agent-pool/DECISIONS.md) D1–D21 and [`BRIEF.md`](./research/cursor-agent-pool/BRIEF.md).
3. [explorations/cursor-agent-pool/RESEARCH.md](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/explorations/cursor-agent-pool/RESEARCH.md) and its `research/2026-09-16-L{1,2,3,4}-brief.md` for
   facts (prices, flags, hook events, sandbox rules); every cited fact carries its brief URL.

## Target Surfaces

- `AGENTS.md` — replace "Token-heavy Codex work" with "Volume pools" (≤ 45 lines).
- `docs/runbooks/agent-pools.md` — new.
- `.cursor/cli.json` — deny `Shell(git)`, `Shell(sudo)`, `Shell(pkexec)` (D21, first-token match); plus
  `.cursor/hooks/deny-shell.sh` on `beforeShellExecution` with `failClosed` denying any token whose
  basename is git/sudo/pkexec (review finding, PR #1162).
- `.cursor/hooks.json` — registers the shell denial hook.
- `.cursor/agents/<name>.md` — only where a model pin pays (D20); none required for acceptance.
- [goals/tsgo-045-effect-idiom-sweep/ops/prompts/50-cursor-lane.md](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/goals/tsgo-045-effect-idiom-sweep/ops/prompts/50-cursor-lane.md) — cite the runbook (optional PR 2).

## Constraints

- Seat map (D16, D18): volume `composer-2.5` → `cursor-grok-4.6-xhigh`; review
  `claude-opus-5-thinking-high` → `gpt-5.6-sol-xhigh`; mechanical `composer-2.5` → `gpt-5.6-luna-high`.
  Never `-fast`, `auto`, `kimi-k3-*`, `claude-fable-5-1-*` on Cursor.
- Floors (D7, D8): Codex union-of-accounts > 5%; Cursor 5% per target bucket as a human dashboard
  check; both dry → hold and notify; Fable children never a fallback; grok-4.6 lanes research-only.
  Amended 2026-09-24 (operator directive, `history/2026-09-27-opus-default.md`): pool 1 is Opus 5.5
  (`claude-opus-5-5`) for every sub-agent; Cursor runs only when the operator authorizes it; Codex
  is opt-in only, its floor and pins kept for that case. Amended 2026-10-01 (operator policy,
  `history/2026-10-01-fallback-chains.md`): Codex is a first-class route again on `gpt-6.1-sol`
  medium, and each orchestrator steps down its own chain to Cursor on Opus 5.5, then grok-build.
  Amended 2026-11-29 (R13, `history/2026-11-29-gpt-6-2-generation.md`): the Codex route is
  `gpt-6.2-sol` medium (since 2026-11-27) and the `review.panel` Codex seat `gpt-6.2-astra` xhigh.
  R16 supersedes these earlier routing decisions on 2026-12-16.
  R17 (`history/2026-12-21-opus-5-6.md`) moves its Opus pins to `claude-opus-5-6`, except Junie.
- Permission hooks must answer `{"permission":"allow"}` (empty stdout on a permission event blocks).
- Corpus rule (D11): nothing from the out-of-repo corpus, client documents, or secrets in a lane.
- Runbook and AGENTS.md wrap at 100 columns; AGENTS.md is the prompt-cache prefix — keep it lean.

## Asking Benjamin

[Ruling R14](./history/2026-11-29-asking-benjamin.md) applies when work needs a
decision, answer, approval or an interactive sign-in step from Benjamin. The interactive agent
asks in the same turn using its native tool, with the recommendation first.
Headless runs and sub-agents return **Needs Benjamin** with the question and
options so the orchestrator can ask. For several decisions, use the repo's
`grill-with-docs` or the harness-neutral `grilling` skill.

The [canonical block](./asking-benjamin.block.md) supplies the per-harness
tools, the workstation write and sign-in routes, and standing authority. Beep projects it into the five supported home
instruction files and the repo's `AGENTS.md` for Cursor. Running
`bun run beep models check --offline` compares the target blocks to the
canonical text. `bun run beep models apply --target asking-benjamin`
previews the group. Adding `--write` publishes and journals each changed
file. Apply the group together when updating the Claude and Junie mirror
copies. Run the check again to verify the result.

Codex's Default-mode route requires the feature flag and a live question.
The Claude Code and Codex Stop-hook judge is a separate lane.
[Ruling R15](./history/2026-12-04-agent-standing-authority.md) supersedes R14.6.
Agents use API or CLI first, then paste the password and one-time code in the browser
with `op-clip`. Ask through the native tool when an interactive challenge blocks sign-in.
The workstation service account writes agent vaults, and the block states the production
and hard-stop boundaries for standing authority.
[Ruling R18](./history/2026-12-24-one-hour-default.md) amends R14. After one hour without an
answer, an agent takes its recommended option if every option is easy to undo. It also asks
before one job starts more than 50 helpers.
[Ruling R19](./history/2026-12-25-owners-merge.md) has the owning session merge its PRs, lets only
P1 and worse findings hold a merge from review round 3, and wakes the orchestrator for blockers only.
Since 2026-12-30 the orchestrator [merges every ready PR](./decisions/2026-12-30-orchestrator-merges-ready-prs.md), and an
owner may still merge its own first.

## Acceptance Criteria

- [x] `AGENTS.md` states the [R16](history/2026-12-16-neon-astra.md) orchestrator order, worker and panel pins, corpus safeguards and runbook link.
- [x] `docs/runbooks/agent-pools.md` contains the Codex meter probe (copy-paste), the Cursor recipe v2 with
  success rule and jq cookbook, the seat map with list prices and buckets, the deny list rationale, the
  hooks/GAPs section, sandbox notes, failure signatures, and cited sources.
- [x] `.cursor/cli.json` denies git/sudo/pkexec and a headless lane's transcript shows zero `git` commands.
- [x] The source and installed Asking Benjamin blocks match. Projection preserves unowned file
  bytes and places Junie's copy before the mirror marker.

## Verification Matrix

| Claim | Command / evidence |
| --- | --- |
| Deny list structural | lane transcript: `grep -oE '"command":"[^"]*"' <lane>.ndjson \| grep -cE '\bgit\b'` = 0 |
| Docs shape | `git diff --check -- AGENTS.md docs/runbooks/agent-pools.md`; wrap ≤ 100 cols |

## Stop Conditions

- A Cursor CLI update changes the hook event names or stdin keys (re-run the smoke first).
- The shared writer cannot take an agent-kind override without behaviour change for Claude rows.
- The lane needs `--sandbox disabled` to complete (stop; report the blocked path; never disable).

## Decision Log

| Date | Decision | Reason | Reversal |
| --- | --- | --- | --- |
| 2026-10-14 | R1–R9 of the routing refresh (Fable orchestrator with Opus children, `gpt-6-astra` as `review.panel`, `grok-4.7` research, `muse.opt-in`, `gpt-6-luna` lightweight, Cursor `-medium`/`-high` ids, Junie volume pool, Junie accounts meter). | Operator rulings in a grilling session over a live routing audit; full table in [`history/2026-10-14-routing-refresh.md`](./history/2026-10-14-routing-refresh.md). | Per-row reversal in that record; re-adopt the seed with `beep models init --adopt`. |
| 2026-10-14 | R10: the accounts poller reuses the Junie access token (cached, then stored) and refreshes in memory only after a 401/403, aborts on a rotated refresh token, and never writes the credential back. | Junie persists a stale access token; JetBrains does not rotate refresh tokens (verified: keyring item unmodified since 2026-09-25 across refreshes; refresh response returned the same token). | Drop the Junie provider from `AccountProvider`. |
| 2026-10-18 | R11: Codex `gpt-6.1-sol` medium (the `codex.heavy` codex-cli binding) is step 2 of the Claude Code fallback chain (Opus 5.5 child → Codex → Cursor `claude-opus-5-5-medium` → grok-build `grok-4.7`); the Codex chain is unchanged and direct Claude stays out of it. | Operator ruling 2026-10-18 while Cursor's Opus quota was exhausted and the Codex CLI had returned to a paid account: Codex is an idle paid pool a Claude orchestrator should be allowed to step down to; record in [`history/2026-10-18-codex-claude-fallback.md`](./history/2026-10-18-codex-claude-fallback.md). | Delete the Codex column from the Claude row in `AGENTS.md` and the runbook; restore the "never in the Claude chain" sentence. |

Each later decision is one file in [`decisions/`](./decisions/).

## Exception Ledger

None yet.
