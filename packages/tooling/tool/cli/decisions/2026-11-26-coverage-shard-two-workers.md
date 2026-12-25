---
title: a sharded coverage partition runs its single producer on two Vitest workers
date: 2026-11-26
reversal: Set CI_COVERAGE_SHARD_WORKERS_ARG back to one worker and plan the shards again for that width.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_SHARD_WORKERS_ARG
enforcedBy: []
---

A sharded coverage job runs one producer, which used one of the runner's four vCPUs. Two Vitest workers cut the shard time to about 0.66 to 0.73 of the one-worker time.

Rejected: more shards, which only queue behind the organization's limit on concurrent hosted jobs. Integration shards keep one worker: a second gave no gain there and pushed native replays past their deadlines.
