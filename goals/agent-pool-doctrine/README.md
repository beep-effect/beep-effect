# Agent Pool Doctrine

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Make the model defaults and per-orchestrator fallback chains binding — Codex on `gpt-6.2-sol`
medium (since 2026-11-27; `gpt-6.1-sol` from 2026-10-01), the Claude Code orchestrator on
`claude-fable-5-1` medium with every Claude child on `claude-opus-5-5` medium, the Codex chain falling back to the Cursor agent on Opus 5.5 and then to
grok-build on `grok-4.7`, the Claude chain to Codex first and then the same two (policy of 2026-10-01,
amended 2026-10-14 with the review panel, Muse opt-in and the Junie volume pool, 2026-10-18
with R11, and 2026-11-29 with R13, the GPT-6.2 generation: `gpt-6.2-sol` and the `gpt-6.2-astra`
review-panel seat) — and make the Cursor lane a measurable, structurally guarded pool: pulse hooks,
a committed deny list, and a runbook every orchestrator can copy from.

## Launch

```text
/goal follow the instructions in goals/agent-pool-doctrine/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/SOURCES.md`](./research/SOURCES.md) - carried source ledger; primary is the exploration.
6. [`history/2026-10-01-fallback-chains.md`](./history/2026-10-01-fallback-chains.md) - the
   2026-10-01 policy, verified identifiers, and the Junie open decision.
7. [`history/2026-10-14-routing-refresh.md`](./history/2026-10-14-routing-refresh.md) - the
   2026-10-14 amendment: Fable orchestrator, `review.panel`, `muse.opt-in`, Junie volume pool and
   its accounts meter (closes the Junie open decision).
8. [`history/2026-10-18-codex-claude-fallback.md`](./history/2026-10-18-codex-claude-fallback.md) - the
   2026-10-18 amendment: Codex `gpt-6.1-sol` becomes step 2 of the Claude Code chain (R11).
9. [`history/2026-11-05-base-conflict-merge-main.md`](./history/2026-11-05-base-conflict-merge-main.md) - the
   2026-11-05 coordination ruling: a base-conflict P0 row means merge `origin/main` now (B1), the
   merge-gate sibling broadcast and `yeet siblings` (B2), three open PRs per packet (B3), finals
   merged as they arrive (B4).
10. [`history/2026-11-29-gpt-6-2-generation.md`](./history/2026-11-29-gpt-6-2-generation.md) - the
    2026-11-29 amendment: Codex pins move to `gpt-6.2-sol` medium and the `review.panel` Codex
    seat to `gpt-6.2-astra` xhigh (R13).
11. [`history/2026-11-29-asking-benjamin.md`](./history/2026-11-29-asking-benjamin.md) - the
    2026-11-29 ruling on native ask tools, instruction projection, grilling, and sign-ins (R14).
12. [`history/2026-12-04-agent-standing-authority.md`](./history/2026-12-04-agent-standing-authority.md) - the
    workstation write route, sign-ins and standing authority (R15).
13. [`../../explorations/cursor-agent-pool/`](../../explorations/cursor-agent-pool/) - BRIEF, DECISIONS
   D1–D21, RESEARCH with the hooks smoke test and the Codex meter proof.

## Current Phase

P1 Implement. First slice landed (uncommitted): the runbook and the `AGENTS.md` pool section are being written
by a `composer-2.5` lane in worktree `cursor-agent-pool` (D15 dogfood); the deny list, hooks adapter,
and `cursor-cli` schema literal are Fable-written in the same worktree.

## Latest Evidence

[`history/2026-09-27-opus-default.md`](./history/2026-09-27-opus-default.md): the routing axis
moved from Codex Astra to Opus 5.5 — `AGENTS.md`, the runbook, the `beep models` seed
(`child.heavy`), and the QA/oracle skills now pin `claude-opus-5-5`; the CLIProxyAPI registry gap
for that id is recorded there.

[`history/2026-09-16-admission-proof.md`](./history/2026-09-16-admission-proof.md): first slice written by
a `composer-2.5` lane under the deny list (0 git commands), package verify green with the `cursor-cli`
literal and conformance test, live ledger rows tagged `cursor-cli` from a real headless run.

## Notes

- Cursor's sandbox write-protects `.cursor/*.json`; lanes cannot author the deny list or hooks.json.
- Never pin a `-fast` id; `composer-2.5-fast` is the product default at 6x input price.
- No Cursor usage scraper, ever (D17). D17 covers Cursor's private endpoints only (operator ruling
  2026-10-06): `bun run beep accounts` (live screen; `status` prints it once) reads the Claude, Codex, Muse Code, and Grok Build
  plan-limit endpoints that their own CLIs call, through the logins the local proxy already holds.
