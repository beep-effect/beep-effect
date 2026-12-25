---
title: a partition handed the run's plan proves the plan allocated every partition it needs
date: 2026-11-26
reversal: Put the full partition lists back into the shard matrices in check.yml and delete the Test Plan job, the --planned-partitions arguments and the plan terms of both aggregates.
governs:
  - src/commands/Ci/CiLane.ts#resolvePartitionedLaneSelection
  - src/commands/Ci/CiLane.ts#provePlannedCiLanePartitions
  - src/commands/Ci/CiLane.ts#PlannedCiLanePartitions
enforcedBy: []
---

Pull requests start only the partitions that have selected tasks, because one full run asks for more hosted jobs than the organization may run at once. Each partition derives the plan again and fails with `unplanned-partition` when the plan left out one it needs, so a partition that was never started cannot read as a pass.
