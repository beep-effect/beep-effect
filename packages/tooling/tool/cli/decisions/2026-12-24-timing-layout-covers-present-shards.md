---
title: a run is timed against a layout that holds every shard the run has
date: 2026-12-24
reversal: Match any layout whose shards are all present, and restore the six recorded rows.
governs:
  - src/commands/Ci/LaneTimings.ts#layoutsCoveringPresentShards
enforcedBy:
  - "test/ci-lane-jobs.test.ts#measures every recorded shard layout's runs and never a run with a red shard as green"
---

The fifth Test Unit layout is contained in the fourth. A run of the fourth layout therefore matched the fifth, and the census ignored `repo-cli-10`, `repo-cli-11` and `law-practice-9` to `-12`: a run where one of those was red read as a 660 s success, and six recorded rows kept that answer.

Those rows now say failure. Success rates and durations for weeks with runs of the fourth layout change slightly.

Rejected: keeping the six recorded answers as they were, which would pin a run with a red shard as a success.
