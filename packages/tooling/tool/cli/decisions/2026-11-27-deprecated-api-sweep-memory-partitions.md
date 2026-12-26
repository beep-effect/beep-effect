---
title: The deprecated-API sweep runs as three memory-sized partitions, not one oxlint process
date: 2026-11-27
reversal: Replace the three oxlint runs of the root script `lint:deprecated-apis` with one run over every sweep root.
governs:
  - src/commands/Quality/Tasks.ts#deprecatedApisSweepStep
enforcedBy: []
---

The root script `lint:deprecated-apis` groups the package families by their measured type-aware oxlint peak at four threads, so each partition stays near 11 GiB: foundation with tooling, drivers with apps, and the remainder. Measured on 2026-11-09, the three partitions peaked at 11.5, 10.9 and 8.5 GiB.
Rejected: one oxlint process over every root, which peaked at 27.2 GiB.
