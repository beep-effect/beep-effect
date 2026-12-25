---
title: a sharded coverage partition runs its single producer on three Vitest workers
date: 2026-12-24
reversal: Set CI_COVERAGE_SHARD_WORKERS_ARG back to --maxWorkers=2.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_SHARD_WORKERS_ARG
enforcedBy:
  - "test/ci-coverage.test.ts#seals a fresh instrumented shard with the complete configured census"
---

A sharded job runs one Vitest producer and nothing beside it on a 4-vCPU, 16 GB hosted runner. Two workers had cut the shard time to about 0.66 to 0.73 of the one-worker time, but the nine repo-cli shards still took 238 to 353 seconds (run 51702710634) and half the runner sat idle. A repo-cli worker held about 1.6 GB at eight workers, so three fit in memory, and the fourth vCPU is left for Vitest's main process, which transforms modules. Measured in run 51704780716 against 51702710634, on machines of like speed: walls about 13% shorter, file seconds 1.27 times higher.

Go back to two workers if file seconds rise by more than 1.3 times, a worker is killed for memory, or a test misses a deadline. Integration shards keep one worker: a second gave no gain there and made native replays miss their deadlines.

Rejected: a fourth worker, which takes the vCPU that Vitest's main process needs.
