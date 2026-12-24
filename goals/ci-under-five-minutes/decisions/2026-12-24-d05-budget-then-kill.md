---
title: "D5. A budget check first, an automatic kill later"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restore the previous timeout-minutes values and remove the budget check"
---

Question: once jobs are fast, what keeps them fast?

Answer: a repo check first. It fails when a job's median runner time passes four minutes. Once the measurements prove
there is room, every job also gets a kill limit. Deploy jobs keep a longer limit, because killing one halfway can leave
infrastructure half changed; their measured time still has to meet the target.

The operator first chose a five-minute kill. D7 moved it to seven.

Rejected: a kill from day one, which fails every slow job until it is fixed; the budget check alone; no guard.
