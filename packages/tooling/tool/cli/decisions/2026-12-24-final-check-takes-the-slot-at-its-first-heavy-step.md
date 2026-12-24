---
title: final-check takes the host slot at its first heavy step
date: 2026-12-24
reversal: Resolve the live concurrency plan once at the top of `runYeetFinalCheck` and drop `takeHostSlot` and `takesHostSlot`.
governs:
  - src/commands/Yeet/internal/FinalCheck.ts#makeFinalCheckHostSlot
  - src/commands/Yeet/internal/FinalCheck.schemas.ts#FinalCheckPlannedStep
  - src/commands/Quality/Quality.plan.ts#slotHolderQualityConcurrencyPlan
  - src/commands/Quality/internal/LaneProofReuse.ts#LANE_PROOF_BOOKKEEPING_ENV
enforcedBy:
  - test/yeet-final-check-host-slot.test.ts#is taken once at the first heavy gate and given back after the last one
  - test/yeet-final-check-host-slot.test.ts#is not taken for steps --resume reuses from a run that held another slot
  - test/yeet-final-check.test.ts#is taken just before a dependency build, which runs at the width of the slot
  - test/yeet-final-check.test.ts#is never taken when no expectation was rewritten
---

`yeet final-check` queued for a host slot before it planned a single gate, so a run with every gate skipped, a run whose gates did not apply to the diff, and a run about to refuse a dirty tree all waited behind other people's work. The slot protects the host from heavy steps only.

The run now plans at the widths a slot holder gets and takes the slot just before the first step that needs it. A gate that is skipped, routed away, without anything to measure, or reused by `--resume` never takes it. The changed-file Biome step, the worker's changeset-status step and the effect-vitest file step finish in seconds and never take it. The focused tests of `expectation-rewrite` alone need no slot, but the gate takes it just before it builds the workspace dependencies of a rewritten test's package on the merge base. Route collection and the coverage scope probe also run before any slot is taken, because their answers decide whether a gate needs one.

The slot is held from that first heavy step until no later gate needs it. It is not given back between heavy gates, because the run would then queue again for each one.

A run that starts without a slot gets narrower widths than it planned. Its steps then run, and save their proofs, at the widths it really has.

`BEEP_HOST_RUN` names a random registry file, so it no longer counts as an input of a saved lane proof. While it did, `--resume` could not reuse a proof from any run that held another slot.

Rejected: skipping the queue when every gate is skipped, because a run whose gates are routed away or reused would still wait for nothing.
