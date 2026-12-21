---
title: "Slice 13a scoped Fallow and Effect compiler proof"
date: 2026-12-21
kind: checkpoint
lane: "feat/sche-cpu-13a-20261221-worker"
reversal: "Keep CPU off; revert the scoped refactor with its tests if removing the CPU admission term."
---

The pre-publication scoped Fallow audit against 429877dbf4 identified introduced cognitive complexity in CPU bypass selection and the combined synthetic filesystem fixture. A shared lightCpuBypassFits query now preserves addition-based memory reservation comparisons across selection and verdict paths. Eight private fixture helpers retain all 89 assertion ASTs unchanged. A typed admissionCpuSlotCapacity query preserves the existing slots getter and makes its runtime use visible to static analysis. No Fallow threshold, configuration, baseline, exception or public policy changed.

The final scoped audit passes with zero dead-code issues, zero complexity findings and zero duplication groups. Package quick lint/check and the nine synthetic CPU fixtures on Node pass; the matching Bun fixtures and fresh exact-head normal worker final-check complete the local receipt. Earlier serial targeted suites pass 42 tests on each runtime, and the legacy scheduler suite passes 173 tests on Node. Existing coverage receipts remain attributed to their original published head rather than the refactored layout.

Both effect-tsgo tsrs and the lane tsrs executable report the Effect-patched 7.1.0-beta+effect-tsgo.0.74.4 compiler; the retained package source/test check evidence includes Effect diagnostics. The corrected commit is held locally under the orchestrator's no-push/no-PR instruction. CPU remains off, profiles and live settings remain unchanged, and the separate memory census remains FAIL with slices 13 and 15 held.
