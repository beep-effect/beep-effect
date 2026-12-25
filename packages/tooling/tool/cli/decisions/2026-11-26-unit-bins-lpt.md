---
title: the unit lane packs packages into even bins that start their heaviest packages first
date: 2026-11-26
reversal: Restore fixed bins in CiLanePartitions.ts and check.yml and remove the startFirst lists and the ciLaneStartOrder call; steps then run in name order.
governs:
  - src/commands/Ci/CiLanePartitions.ts#CI_LANE_PARTITIONS
enforcedBy: []
---

Bins are packed by each package's mean measured time over green runs, so that every job's median stays under 3.5 minutes. Setup takes about half of that, so a bin with little work saves almost nothing: after the package deletions of December 2026, eight unit bins and fourteen repo-cli shards do what thirteen and seventeen did. The heaviest packages in a bin start first, because a heavy package that starts last runs alone while the other workers idle.

Merge bins again when packages are deleted. Rejected: fewer, longer bins, whose slow runs pass five minutes; more bins, where setup takes most of every job.
