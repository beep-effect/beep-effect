---
title: a sharded coverage partition runs its single producer on three Vitest workers
date: 2026-12-24
reversal: Set CI_COVERAGE_SHARD_WORKERS_ARG back to --maxWorkers=2.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_SHARD_WORKERS_ARG
enforcedBy:
  - "test/ci-coverage.test.ts#seals a fresh instrumented shard with the complete configured census"
---

A sharded job runs one Vitest producer and nothing beside it on a 4-vCPU, 16 GB
hosted runner. On two workers the nine repo-cli shards took 238 to 353 seconds
(run 51702710634), so half the runner sat idle. A repo-cli worker held about
1.6 GB at eight workers, so three fit in memory, and the fourth vCPU is left for
Vitest's main process, which transforms modules.

This replaces the two-worker ruling of 2026-11-10 in goals/ci-lane-economics.
That ruling's limits still hold: go back to two workers if file seconds rise by
more than 1.3 times, a worker is killed for memory, or a test misses a deadline.
