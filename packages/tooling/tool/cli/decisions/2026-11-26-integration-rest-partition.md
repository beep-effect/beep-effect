---
title: the integration catch-all partition runs the root integration lane, not a package list
date: 2026-11-26
reversal: Run the integration tasks separately after proving all three task shapes are covered.
governs:
  - src/commands/Ci/CiLane.ts#isIntegrationRestPartition
  - src/commands/Ci/CiLane.ts#runCiPartitionExecution
enforcedBy: []
---


The leg always runs: Turbo scopes its parallel, unsplit and serial tasks itself and only the parallel
task is in the proof; a package-list catch-all would drop the unsplit and serial tasks.
