---
title: a coverage partition seals its packages four at a time
date: 2026-12-24
reversal: Set COVERAGE_SEAL_WIDTH back to 1.
governs:
  - src/commands/Quality/internal/CoverageArtifacts.ts#COVERAGE_SEAL_WIDTH
enforcedBy:
  - "test/coverage-artifacts.test.ts#seals the packages of one partition side by side and lists them in plan order"
---

Sealing a package starts one Vitest process that lists its configured sources. A unit bin sealed about 25 packages one after another, 20 to 45 seconds per job (run 51704780716), after its tests had ended and the 4-vCPU runner was idle.

Each package reads its own reports and writes its own digest-named directory, so the packages share nothing. The manifest keeps the order of the plan. Consumers still recount every source on their own route (see coverage-census-warm-processes).

Rejected: the warm census for producers, which would make both routes the same.
