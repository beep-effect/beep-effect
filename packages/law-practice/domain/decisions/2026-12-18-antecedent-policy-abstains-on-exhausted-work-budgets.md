---
title: The antecedent policy abstains when its shared work budgets run out
date: 2026-12-18
reversal: Give each tree its own chain allowance, refund failed reservations, and fold term scans into the chain budget.
governs:
  - src/values/ClaimElement/Antecedent.policy.ts#MAX_CHAIN_WORK
  - src/values/ClaimElement/Antecedent.policy.ts#TERM_WORK_PER_TERM
  - src/values/ClaimElement/Antecedent.policy.ts#spendChainWork
  - src/values/ClaimElement/Antecedent.policy.ts#chainsOf
enforcedBy: []
---

One chain budget (`MAX_CHAIN_WORK`) is shared by the whole policy invocation, and term scans draw on a separate allowance of `TERM_WORK_PER_TERM` units per located term capped at `MAX_TERM_WORK`. Work is charged before paths are copied or terms scanned, and a failed reservation consumes the remainder, so a later tree cannot reset it. On exhaustion the affected claim's enumeration is discarded and the term is reported as `chain-work-limit`; missing or non-earlier parents stay semantic findings.
Reason: a partially enumerated dependency graph would resolve terms on evidence it never finished reading, and an adversary supplying many terms must not buy unbounded scan work.
Rejected: accepting partial enumerations, per-tree budgets, and charging term scans against path enumeration capacity.
