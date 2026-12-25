# Agent Pool Doctrine Spec

## Objective

Bind the pool order and admit the Cursor lane as a measurable second volume pool. Graduated from
the cursor-agent-pool exploration: its [brief](./research/cursor-agent-pool/BRIEF.md) and its
[decisions](./research/cursor-agent-pool/DECISIONS.md) D1–D21, which are the decision log.

## Non-Goals

- Reading Cursor usage programmatically (private endpoints; D17). No scraper, cookie reuse, or client.
- A CLIProxyAPI Cursor executor or any path that makes Cursor a Workflow-child model (D6).
- Deduplicating the three `hook-pulse.sh` copies before adding the fourth (D14).
- Cloud Agents API or the self-hosted worker as the volume surface.
- A `.cursor/rules/*.mdc` restating `AGENTS.md`; copied skills; a full agents mirror (D20).
- Any change to how `codex exec` lanes run when the operator opts into one (pins, sandbox,
  `--add-dir`, commit flags stay as the Codex rules state them).
- The picker command (`beep agent-pool pick`).

## Source Hierarchy

1. `AGENTS.md` (repo laws) and `standards/ARCHITECTURE.md`.
2. [`DECISIONS.md`](./research/cursor-agent-pool/DECISIONS.md) D1–D21 and [`BRIEF.md`](./research/cursor-agent-pool/BRIEF.md).
3. [explorations/cursor-agent-pool/RESEARCH.md](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/explorations/cursor-agent-pool/RESEARCH.md) and its `research/2026-09-16-L{1,2,3,4}-brief.md` for
   facts (prices, flags, hook events, sandbox rules); every cited fact carries its brief URL.
4. `packages/tooling/library/ai-metrics/src/hook-pulse.ts` — the ledger schema is the oracle for rows.

## Target Surfaces

- `AGENTS.md` — replace "Token-heavy Codex work" with "Volume pools" (≤ 45 lines).
- `docs/runbooks/agent-pools.md` — new.
- `.cursor/cli.json` — deny `Shell(git)`, `Shell(sudo)`, `Shell(pkexec)` (D21, first-token match); plus
  `.cursor/hooks/deny-shell.sh` on `beforeShellExecution` with `failClosed` denying any token whose
  basename is git/sudo/pkexec (review finding, PR #1162).
- `.cursor/hooks.json`, `.cursor/hooks/hook-pulse.sh` — camelCase→PascalCase adapter over the shared
  writer, `agentKind cursor-cli` (D14, D19); `.claude/hooks/hook-pulse.sh` gains one env knob for the
  agent kind.
- `packages/tooling/library/ai-metrics/src/hook-pulse.ts` — `HookPulseAgentKind` += `"cursor-cli"`;
  `test/hook-pulse-writer.test.ts` — conformance case through the Cursor adapter.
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
- Hooks (D9, D13): pulse rows must flow for preToolUse, postToolUse, postToolUseFailure, sessionEnd;
  `stop`/`beforeSubmitPrompt` are registered but recorded as headless GAPs; Notification is a GAP.
- Permission hooks must answer `{"permission":"allow"}` (empty stdout on a permission event blocks), and
  the answer is written before any metrics work, which is capped at 3 s.
- Only events with a `HookPulseEvent` literal are wired to the pulse adapter (no `sessionStart`).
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

## Acceptance Criteria

- `AGENTS.md` states the [R16](history/2026-12-16-neon-astra.md) orchestrator order, worker and panel pins, corpus safeguards and runbook link.
- `docs/runbooks/agent-pools.md` contains the Codex meter probe (copy-paste), the Cursor recipe v2 with
  success rule and jq cookbook, the seat map with list prices and buckets, the deny list rationale, the
  hooks/GAPs section, sandbox notes, failure signatures, and cited sources.
- `.cursor/cli.json` denies git/sudo/pkexec and a headless lane's transcript shows zero `git` commands.
- `bun run beep quality package-verify @beep/repo-ai-metrics --quick` passes with the new literal and a
  test that runs `.cursor/hooks/hook-pulse.sh` on a Cursor-shaped `preToolUse` payload and decodes a
  row with `agentKind: cursor-cli`.
- A real headless `cursor-agent -p` run in the worktree leaves pulse rows with `agentKind: cursor-cli`
  in the agent-evidence ledger (admission proof, D9).

- The source and installed Asking Benjamin blocks match. Projection preserves unowned file
  bytes and places Junie's copy before the mirror marker.

## Verification Matrix

| Claim | Command / evidence |
| --- | --- |
| Literal + adapter decode | `bun run beep quality package-verify @beep/repo-ai-metrics --quick` |
| Deny list structural | lane transcript: `grep -oE '"command":"[^"]*"' <lane>.ndjson \| grep -cE '\bgit\b'` = 0 |
| Hooks fire headless | rows in `$XDG_STATE_HOME/beep/agent-evidence/hook-pulse-*.ndjson` with `cursor-cli` |
| Docs shape | `git diff --check -- AGENTS.md docs/runbooks/agent-pools.md`; wrap ≤ 100 cols |
| Packet hygiene | `jq . goals/agent-pool-doctrine/ops/manifest.json`; `bun run beep lint reflection-artifacts` |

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

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug agent-pool-doctrine`; add a `kind: decision` file there, never edit this block._

### research-intake-2026-11 routed 69 affirmative findings here, 2026-11-07

The research-intake-2026-11 intake routed 191 findings to this packet (69 affirmative, 7 critiques or disputes; 157 public, the rest from the private partition and not quoted). Per-finding rows with spans live in the research library. Strongest public evidence:

- citesAsEvidence: https://cursor.com/docs/skills — Only the home Cursor skills directory syncs to Cloud Agents; the home agents skills directory, project skills and other local files stay local.
- supports: https://www.steptoe.com/en/news-publications/step-into-ip-blog/the-weekly-inference-cocounsel-verification-citations.html — Cross-model adversarial review of citation checks, which matches separate-reviewer-session doctrine.
- supports: https://governedautonomy.org/standards/imda-agentic-ai/ — IMDA recommends issuing and tracking all agent identities and permissions from a centralised registry.
- citesAsEvidence: https://www.anthropic.com/research/multiagent-systems — A coordinating swarm and independent parallel agents found largely disjoint vulnerability sets. Combining fan-out strategies increases coverage.
- citesAsEvidence: https://platform.claude.com/docs/en/build-with-claude/task-budgets — Effort and task budget are separate controls: effort sets per-step depth and the budget sets total breadth. This matters for routing doctrine that pins effort levels.

This amendment adds evidence only; it changes no acceptance criterion. The owning lane decides whether any finding changes its plan.

Lane feat/research-intake-2026-11

Reverse: Delete this decision file and regenerate the block; the findings stay in the library

### R13: Codex pins move to the GPT-6.2 generation, 2026-11-29

Operator ruling 2026-11-29 (R13): `codex.heavy` and `codex.plan` bind `gpt-6.2-sol` medium (effective 2026-11-27) and the `review.panel` Codex seat binds `gpt-6.2-astra` xhigh (2026-11-29); `gpt-6.1-sol` and `gpt-6-astra` join the superseded list; chain shapes and efforts are unchanged, so Codex stays step 2 of the Claude chain (R11).

The Codex catalog labels both old pins "Previous generation" and ranks `gpt-6.2-sol` and `gpt-6.2-astra` first and second; both passed `codex exec` and proxy probes on 2026-11-29; the 2026-11-27 change had left the review seat and the repo/Junie targets stale. Record: goals/agent-pool-doctrine/history/2026-11-29-gpt-6-2-generation.md.

Lane chore/gpt-6-2-routing · PR #3673

Reverse: Re-bind codex.heavy/codex.plan to gpt-6.1-sol and the Codex review.panel seat to gpt-6-astra, drop both from the superseded list, re-adopt with beep models init --adopt

### R14: Asking Benjamin in every harness, 2026-11-29

Benjamin chose native ask tools, orchestrator hand-back for unattended work, a
canonical beep projection with drift detection, Default-mode Codex opt-in and
live proof, a Claude/Codex Stop judge in a separate lane, portable grilling, and
clipboard or one-line operator handoff for sign-ins. The six decisions and
their evidence are in the R14 record, `goals/agent-pool-doctrine/history/2026-11-29-asking-benjamin.md`.

Lane feat/asking-benjamin

Reverse: Follow the six reversals in history/2026-11-29-asking-benjamin.md and restore projected files from their Models journals where applicable

### R15: Agent standing authority and the workstation write route, 2026-12-04

Benjamin authorized agents to handle procedural secrets, sign-ins, console
settings, non-production deploys, feature pushes, dev servers, merged worktree
cleanup and their own green PRs through the existing gate. The production and
hard-stop boundaries remain in force. This supersedes R14.6. The
R15 record, `goals/agent-pool-doctrine/history/2026-12-04-agent-standing-authority.md`, points to his
binding answers in the inventory-import repository’s Agent Autonomy exploration.

Lane doctrine/onepassword-write-route

Reverse: Record a successor ruling, amend the canonical Asking Benjamin block and re-project it with beep models

### R10 amended: the Junie poller accepts a rotated refresh token, 2026-12-09

Operator ruling 2026-12-09 (Benjamin chose the poller fix). R10 and R9 aborted a Junie poll when a JetBrains OAuth grant answered with a changed refresh_token, on the premise that JetBrains does not rotate on this route. JetBrains now returns a rotated refresh_token, so `beep accounts` reported JetBrains AI as needs-login while Junie itself was signed in.

Evidence (2026-12-09): the `junie-cli` Secret Service item was last modified 2026-09-25 and its access token expired that day, yet `junie` 26.12.1 started "Logged in" with licence AIP from those saved credentials. Junie refreshes from the stored token, discards the replacement and never writes back, so the stored refresh token stays valid after a rotation. The abort ran after the grant had already been spent, so it protected nothing.

The poller now does what Junie does: it uses the returned access token (and ID token) in memory, never uses or keeps the rotated refresh token, and writes nothing. Both grants (`refresh_token` and `switch_audience`) follow this rule. HTTP 400/401 from a grant stays NeedsLogin. Verified live: JetBrains AI Pro answered Ok with its cycle credits and reset date.

Lane fix/accounts-junie-rotated-refresh

Reverse: Restore the rotation abort in junieRefreshOutcome and the switch_audience branch of AccountsUsage.service.ts

### Verify the installed instructions at the adoption revision, 2026-12-21

Use the six matched projections recorded in #3738 as the workstation acceptance result. The canonical source is byte-identical at the later #3775 adoption and current main. The later workstation check also reports zero drift. Keep the independent worker findings visible. Its older manifest and absent Junie marker preclude a safe write there, and the worker cannot stand in for the original workstation. The December 21 acceptance review records the comparisons and the isolated five-file projection check.

Lane docs/pool-doctrine-proof

Reverse: Reopen verification if the canonical instructions change or a later workstation check reports drift.

### R17: Opus pins move to claude-opus-5-6, 2026-12-21

Benjamin directed the move from Opus 5.5 to Opus 5.6 for every default. Roles, order and efforts are unchanged.
`junie.volume` stays on `claude-opus-5-5` because Junie 26.12.2 rejects the new id. The bare 5.5 id therefore
stays out of the global superseded list and is recorded per binding.
The R17 record, `goals/agent-pool-doctrine/history/2026-12-21-opus-5-6.md`, holds the rulings and evidence.

## Reversal

`beep models` re-projects the seed and manifest values only. These pins are written by hand and need restoring too:

- The model in the seven `.claude/agents/*.md` frontmatter blocks, to `claude-opus-5-5`.
- The new-instance default and its model block in `AccountsPool.logic.ts`, to `claude-opus-5-5`.
- The `claude` and `proxy-opus` profiles in `Library.mine.runner.ts`, to `claude-opus-5-5`, and its `cursor` profile, to
  `claude-opus-5-5-medium`.
- The default reviewer in `Drawings.critics.ts`, to the name `claude-opus-5.5` and the model `claude-opus-5-5`.
- The QA judge, all in one change so the launch hint and the recorded judge agree with the projected `qa.judge` row: the
  next step in `JudgePack.ts`, the vision-judge line in `Drawings.command.ts`, `browser-qa-loop/SKILL.md`, and the
  `judge.model` value in `judge-prompt.md` and `drawing-judge-prompt.md`, to `claude-opus-5-5`.
- The help text, printed next steps, skills and tests that name those values.

The `--reviewers` name moves with the model, as in earlier generations. An old name is rejected with the list of known
names, so a run never records findings under a model that did not produce them.

Keep `junie.volume` on `claude-opus-5-5`, and keep `claude-opus-5-6` accepted as an account-pool model.

Reverse: Restore claude-opus-5-5 in Models.seed.ts and the workstation manifest, re-project with beep models, then restore the pins listed under Reversal

### R18: One-hour default for questions that are easy to undo, and a question before 50 helpers, 2026-12-24

After one hour without an answer, an agent takes its recommended option if every option is easy to undo, records it
and tells Benjamin. Spending, deleting, production and access always wait for him. An agent asks before one job
starts more than 50 helpers.
The R18 record, `goals/agent-pool-doctrine/history/2026-12-24-one-hour-default.md`, holds the rulings and the test.

Lane docs/asking-timed-answer

Reverse: Restore the R14 text in the canonical Asking Benjamin block and re-project it with beep models

<!-- beep:decisions:end -->

## Exception Ledger

None yet.
