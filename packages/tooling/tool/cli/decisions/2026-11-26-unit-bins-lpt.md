---
title: the unit lane packs packages into LPT bins that start their heaviest packages first
date: 2026-11-26
reversal: Restore fixed bins in CiLanePartitions.ts and check.yml and remove the startFirst lists and the ciLaneStartOrder call; steps then run in name order.
governs:
  - src/commands/Ci/CiLanePartitions.ts#CI_LANE_PARTITIONS
enforcedBy: []
---

Bins are packed by each package's worst measured time over several green runs, so every job ends in less than ten minutes. The heaviest packages in a bin start first, because a heavy package that starts last runs alone while the other workers idle.

Rejected: one more bin, which leaves the start order to chance.
