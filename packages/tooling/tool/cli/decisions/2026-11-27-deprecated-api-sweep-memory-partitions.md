---
title: The deprecated-API sweep runs as three memory-sized partitions, not one oxlint process
date: 2026-11-27
reversal: Replace deprecatedApiSweepPartitions with one partition over every sweep root and drop claimedFamilies.
governs:
  - src/commands/Lint/LintDeprecatedApis.schemas.ts#claimedFamilies
  - src/commands/Lint/LintDeprecatedApis.schemas.ts#deprecatedApiSweepPartitions
enforcedBy: []
---

claimedFamilies groups the package families by their measured type-aware oxlint peak at four threads, so each partition stays near 11 GiB: foundation with tooling, drivers with apps, and the remainder. Measured on 2026-11-09, the three partitions peaked at 11.5, 10.9 and 8.5 GiB.
Rejected: one oxlint process over every root, which peaked at 27.2 GiB.
