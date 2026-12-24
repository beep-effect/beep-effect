---
title: Changed-scope policy state width uses the remaining Turbo slots
date: 2026-12-21
reversal: Give the state graph one fixed slot again and drop POLICY_UNSCOPED_STATE_MAX_WIDTH.
governs:
  - src/commands/Quality/Tasks.ts#POLICY_UNSCOPED_STATE_MAX_WIDTH
enforcedBy:
  - test/quality-policy-width.test.ts
---

Reserve two Turbo slots for medium, give state
the remaining slots up to a ceiling of two, then return unused slots to medium.
Both Turbo graphs retain their tasks, filters, proof base and failure behavior.

At budgets below three, run medium, state and doctor in separate stages. Medium
gets the complete budget. A budget of one cannot meet the medium >=2 gate;
respect that limit and report the unmet gate instead of increasing the budget.

`policyLint` bounds Turbo tasks. The doctor remains outside that slot count,
as in the existing doctor placement; its process and archive children still
contribute to the hosted memory and latency gate. Full-scope planning is unchanged.
No savings are established without a qualified hosted A/B.
