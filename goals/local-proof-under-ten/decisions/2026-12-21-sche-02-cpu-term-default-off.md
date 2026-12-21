---
title: "SCHE-02 CPU schema and admission term stay default-off"
date: 2026-12-21
reversal: "Keep the cpu protocol key off; revert this slice to remove the implementation while existing additive records remain readable."
---

Slice 13a implements the CPU policy settled on December 9 without activating it. AdmissionCpuPolicy derives max(1, floor(poolCpus / minRunCpus)) slots with minRunCpus defaulting to four. New quality-task and final-check-gate kinds remain behind the units gate. The optional cpuSlots field belongs to the admission unit; full-proof always holds one slot, and root-task eligibility is computed from unshared Turbo and Vitest widths before peer sharing. Existing publish, review-fix, Cache and merged-preview requests remain memory-only.

The additive v2 cpu key is off, shadow or on and defaults off. CPU and memory must both fit in self-selection and the promotion race check. Light work may pass CPU-blocked heads only while reserving the memory of every passed ticket. EASY retains its ETA reservation and projects both resources; fairness retains its existing order. Legacy full-proof leases without CPU metadata still consume a slot when the CPU key is on. With the key off, writers strip CPU unit metadata and existing lifecycle byte fixtures remain applicable.

Shadow evidence is an optional cpuShadow payload on existing admission and release rows, not a new journal event kind. It captures the CPU verdict at the memory-admissible promotion scan, including requested slots, active slots, capacity and wouldWait. Every shadow admission retains its own verdict, including would-wait admissions, without blocking. CPU occupancy also appears in snapshots and pressure stamps. No CPU pool means no CPU term; invalid optional pool input is ignored without discarding valid existing widths. The existing bounded host-budget reader moves to MemoryStats.service.ts and is re-exported from Quality.plan.ts so the scheduler can reuse it without a runtime cycle or a second reader.

This slice changes no root-task or final-check admission caller, width-sharing membership, compute-profile default, deadline, memory weight calibration, backfill setting, enforcement setting or machine configuration. Slices 13 through 15, activation, the live shadow window and the memory census remain separate. The SCHE-07 census is neither run nor accepted here.

The separate [December 21 SCHE-07 census](../history/2026-12-21-sche-07-memory-shadow-census.md), supplied by the orchestrator, fails on undercharges and incomplete coverage. It holds slices 13 and 15 and reinforces that this slice ships with the CPU key off. This lane collected no additional census data.
