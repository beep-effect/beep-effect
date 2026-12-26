---
title: Each CLI test shard divides the collected test files itself, by saved timings that only a refresh edits
date: 2026-12-25
reversal: Restore vitest.shards.json, buildVitestShardPlan and makeMeasuredSequencer from commit 235945184eb and delete vitest.sequencer.ts, vitest.timings.json and this file with its pointer.
governs:
  - vitest.sequencer.ts#makeTimedSequencer
  - src/commands/Ci/CiLptAssign.ts#divideTestFiles
enforcedBy:
  - test/ci-divide-test-files.test.ts#every file lands in exactly one shard, the same one in every job, whatever the saved timings say
---

Operator ruling, 2026-12-25: a pull request that adds, moves or deletes a test file must not edit a shared list, because nearly every parallel pull request then conflicts on it. The tracked plan named the files of each shard and had to be regenerated for each such change.

Now each shard job takes the files Vitest collected and packs them by `vitest.timings.json`, longest first, each into the lightest shard. All jobs of a run, and a rerun of its failed jobs, check out one commit, so they collect the same files, read the same timings and agree without talking to each other. The coverage job still fails unless the shards together ran each file once.

The timings stay in the repository, and only `beep ci partitions rebalance --write --run <green main run>` edits them. A file without a timing weighs as much as the average timed file and starts before the timed files of its Vitest project in that shard; a timing without a file is ignored. So missing or old timings make shards uneven and never drop a test. Calculated from the file times of five main runs of 2026-12-25, a division with no timings at all would give a slowest job of about 220 seconds. The first hosted run with this change took 27 seconds longer than calculated, so expect up to about 250 seconds, against the seven-minute limit. `rebalance --check` warns of deleted files and the CI Job Budget fails when a job grows slow; either is the sign to refresh.

Rejected: timings from an artifact or the Actions cache. One job would have to fetch them and hand them to every shard, a rerun or a fork could see others, and a failed download would need this same fallback. Rejected: one job that computes the division, which every shard then waits for.
