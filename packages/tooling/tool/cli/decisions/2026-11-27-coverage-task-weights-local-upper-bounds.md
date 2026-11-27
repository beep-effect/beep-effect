---
title: Coverage shard weights are locally measured upper bounds
date: 2026-11-27
reversal: Re-derive COVERAGE_TASK_WEIGHT_SECONDS from hosted per-task coverage durations once a hosted run exposes them.
governs:
  - src/commands/Quality/internal/CoverageScope.ts#COVERAGE_TASK_WEIGHT_SECONDS
enforcedBy: []
---

The full-run shard weights are sequential coverage-task seconds measured locally on 2026-11-09 under
the production topology (one Vitest worker per mixed shard, two for `@beep/repo-cli`), on a loaded
64-thread workstation, so every value is an upper bound. `@beep/law-practice-server` never finished
inside that baseline, so its weight is one solo run at the same one-worker topology. The weights decide
placement only: every coverage owner is still assigned exactly once, and the two long poles land alone.
Rejected: weights from hosted per-task durations. Hosted coverage runs inside the Test Unit partitions,
whose Turbo summaries hold only the prebuild, so no hosted run exposes them; the earlier hosted profiles
weighed law-practice-server at about 52 and 104 s and made it the critical path of the full run.
