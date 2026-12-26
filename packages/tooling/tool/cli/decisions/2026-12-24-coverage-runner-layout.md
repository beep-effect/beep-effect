---
title: coverage producers run three at a time, and owner discovery four at a time, on the 4-vCPU runner
date: 2026-12-24
reversal: Set CI_COVERAGE_COMPOUND_STEP_CONCURRENCY back to 2, and discover owners two at a time.
governs:
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_COMPOUND_STEP_CONCURRENCY
  - src/commands/Ci/CiCoverage.ts#CI_COVERAGE_DISCOVERY_CONCURRENCY
enforcedBy: []
---

Hosted ubuntu runners expose 4 vCPUs and 16 GB. With one worker for each producer, or two for the packages in `coverage-long-packages-more-workers`, three producers fit beside the step runner; their steps are buffered so the logs do not interleave. Two at a time left a unit bin at 351 to 530 seconds (run 51702710634) with two vCPUs idle.
Discovery is one CPU-bound `vitest list` boot per invocation, about 1.4 s, so it runs four at a time, one per core; a producer only discovers its own partition. The Coverage Regression consumer discovers every owner, and since `2026-12-24-coverage-census-warm-processes.md` it answers those lookups from one census, whose width follows the host. The width here still bounds the package scripts it reads and the few unit-only commands that the census has to add.

Go back to two producers if package walls rise by more than 1.3 times or a producer is killed for memory.

Rejected: one producer per step, which idles three of four vCPUs; four producers, which leave no core for the step runner; two-at-a-time discovery, which took 139 s on the consumer.
