---
title: The census shard pickup tripwire follows the hosted shard overflow threshold
date: 2026-11-26
reversal: Drop the 2026-11-13 entry from CI_LANE_TIMING_QUEUE_TRIPWIRE_CHANGES so every window is judged at the earlier tripwire.
governs:
  - src/commands/Ci/LaneTimings.ts#CI_LANE_TIMING_QUEUE_TRIPWIRE_CHANGES
enforcedBy: []
---

Test shards stay on hosted runners and overflow to the self-hosted pool only after a 10-minute hosted wait, so the tripwire for windows from 2026-11-13 is a p95 of 10 minutes. Earlier windows keep the earlier tripwire, so their reports reproduce.

Rejected: moving every shard to the self-hosted pool, which exceeds the Spot quota and the cost ceiling.
