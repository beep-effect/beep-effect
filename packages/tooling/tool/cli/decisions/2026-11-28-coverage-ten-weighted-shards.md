---
title: Full coverage runs ten weighted shards in one fleet job
date: 2026-11-28
reversal: Change COVERAGE_FULL_SHARD_COUNT and plan the shards again.
governs:
  - src/commands/Quality/Tasks.ts#COVERAGE_FULL_SHARD_COUNT
enforcedBy: []
---

One fleet job builds once and then runs ten weighted shards. `@beep/repo-cli` gets its own shard with two Vitest workers, and `@beep/law-practice-server` gets its own shard; the other shards run one worker each.

Rejected: five shards with two workers each. The two longest packages held the other shards back, and the job took more than 20 minutes.
