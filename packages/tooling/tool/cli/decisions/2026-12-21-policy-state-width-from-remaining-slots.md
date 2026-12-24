---
title: Changed-scope policy state width uses the remaining Turbo slots
date: 2026-12-21
reversal: Revert the LINT-02 slice 2 commit to restore a fixed one-slot state graph.
governs:
  - src/commands/Quality/Tasks.ts#POLICY_UNSCOPED_STATE_MAX_WIDTH
enforcedBy:
  - test/quality-policy-width.test.ts#changed-scope policy width
---

Replaces the fixed one-slot state width of heavy-pool-diet LINT-02 slice 1 (`2026-11-28-policy-unscoped-state-width-one`, now deleted) with slice 2. Reserve two Turbo slots for medium, give state the remaining slots up to a ceiling of two, then return unused slots to medium. Both Turbo graphs keep their tasks, filters, proof base and failure behavior.
At budgets below three, run medium, state and doctor in separate stages, and medium gets the whole budget. A budget of one cannot meet the medium >=2 gate: respect the limit and report the unmet gate instead of raising the budget.
`policyLint` bounds Turbo tasks. The doctor stays outside that slot count, as before; its process and archive children still count toward the hosted memory and latency gate. Full-scope planning is unchanged.
Accepted limit: no savings are established without the packet's qualified hosted A/B.
