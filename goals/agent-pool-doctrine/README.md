# Agent Pool Doctrine

## Status

Status: the first lines of [`SPEC.md`](./SPEC.md).

## Mission

Apply [R16](history/2026-12-16-neon-astra.md) as amended by the
[R16.6 thread handoff ruling](history/2026-12-21-thread-handoff.md),
with the Opus pins from [R17](history/2026-12-21-opus-5-6.md),
across model defaults, fallback order and review seats.
Keep the Cursor pool bounded with a committed deny list and reusable launch recipes.

## Launch

```text
/goal follow the instructions in goals/agent-pool-doctrine/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`research/SOURCES.md`](./research/SOURCES.md) - carried source ledger; primary is the exploration.
5. [`history/2026-10-01-fallback-chains.md`](./history/2026-10-01-fallback-chains.md) - the
   2026-10-01 policy, verified identifiers, and the Junie open decision.
6. [`history/2026-10-14-routing-refresh.md`](./history/2026-10-14-routing-refresh.md) - the
   2026-10-14 amendment: Fable orchestrator, `review.panel`, `muse.opt-in`, Junie volume pool and
   its accounts meter (closes the Junie open decision).
7. [`history/2026-10-18-codex-claude-fallback.md`](./history/2026-10-18-codex-claude-fallback.md) - the
   2026-10-18 amendment: Codex `gpt-6.1-sol` becomes step 2 of the Claude Code chain (R11).
8. [`history/2026-11-05-base-conflict-merge-main.md`](./history/2026-11-05-base-conflict-merge-main.md) - the
   2026-11-05 coordination ruling: a base-conflict P0 row means merge `origin/main` now (B1), the
   merge-gate sibling broadcast and `yeet siblings` (B2), three open PRs per packet (B3), finals
   merged as they arrive (B4).
9. [`history/2026-11-29-gpt-6-2-generation.md`](./history/2026-11-29-gpt-6-2-generation.md) - the
    2026-11-29 amendment: Codex pins move to `gpt-6.2-sol` medium and the `review.panel` Codex
    seat to `gpt-6.2-astra` xhigh (R13).
10. [`history/2026-11-29-asking-benjamin.md`](./history/2026-11-29-asking-benjamin.md) - the
    2026-11-29 ruling on native ask tools, instruction projection, grilling, and sign-ins (R14).
11. [`history/2026-12-04-agent-standing-authority.md`](./history/2026-12-04-agent-standing-authority.md) - the
    workstation write route, sign-ins and standing authority (R15).
12. [R16](./history/2026-12-16-neon-astra.md) records the current routing order and model
    defaults.
13. The [R16.6 amendment](./history/2026-12-21-thread-handoff.md) covers unrelated goals
    after three or more thread compactions.
14. [R17](./history/2026-12-21-opus-5-6.md) moves the Opus pins to `claude-opus-5-6`, except Junie.
15. [R18](./history/2026-12-24-one-hour-default.md) sets the one-hour default for questions that are
    easy to undo, and the question before 50 helpers.
16. [R19](./history/2026-12-25-owners-merge.md) has owners merge their own PRs, limits what holds a merge from
    review round 3, and says when the orchestrator is woken. Its first ruling is amended: the orchestrator
    [merges every ready PR](./decisions/2026-12-30-orchestrator-merges-ready-prs.md).
17. The source exploration's [brief](./research/cursor-agent-pool/BRIEF.md) and
    [decisions](./research/cursor-agent-pool/DECISIONS.md) D1–D22. The
    [archived packet](https://github.com/beep-effect/beep-effect-goals-archive/tree/main/explorations/cursor-agent-pool)
    has the research, including the hooks smoke test and the Codex meter proof.

## Current Phase

[PR #3781](https://github.com/beep-effect/beep-effect/pull/3781) recorded the acceptance evidence.
[PR #3784](https://github.com/beep-effect/beep-effect/pull/3784) closes the goal.

Cursor admission shipped in #1162 and the current routing policy shipped in #3775.
The [acceptance review](./history/2026-12-21-acceptance.md) ties the workstation
checks to the current instruction source and records the limits of the worker checks.

## Latest Evidence

The [December verification](./history/2026-12-21-acceptance.md) covers 250 tests,
the package check, a clean seed, five simulated home projections and the repository
copy. The worker's installed configuration still has drift. No home files were changed.

[`history/2026-09-16-admission-proof.md`](./history/2026-09-16-admission-proof.md): first slice written by
a `composer-2.5` lane under the deny list (0 git commands), package verify green with the `cursor-cli`
literal and conformance test, live ledger rows tagged `cursor-cli` from a real headless run.

## Notes

- Cursor's sandbox write-protects `.cursor/*.json`; lanes cannot author the deny list or hooks.json.
- Never pin a `-fast` id; `composer-2.5-fast` is the product default at 6x input price.
- No Cursor usage scraper, ever (D17). D17 covers Cursor's private endpoints only (operator ruling
  2026-10-06): `bun run beep accounts` (live screen; `status` prints it once) reads the Claude, Codex, Muse Code, and Grok Build
  plan-limit endpoints that their own CLIs call, through the logins the local proxy already holds.
