---
title: CI jobs are sized for a median of three and a half minutes
date: 2026-12-24
reversal: Choose another median, and move the four-minute limit (CI_JOB_BUDGET_SECONDS in JobBudget.schemas.ts) and the seven-minute kill limit with it.
governs:
  - src/commands/Ci/JobBudget.ts#ciJobBudgetReport
  - src/commands/Ci/CiLanePartitions.ts#CI_LANE_PARTITIONS
enforcedBy: []
---

Benjamin ruled on 2026-12-24 that every CI job finishes in under five minutes of runner time: from the moment a runner starts the job until it ends, with a cold cache and a slow runner included. Only green first attempts count: a rerun does not, and neither does time spent waiting for a free runner. The ruling covers every workflow, without a list of exceptions. A deploy may have a longer kill limit, but it has the same target.

GitHub's runners differ in speed, so a job needs room below the limit. Of 1,388 green first-attempt Test Unit jobs from December 2026, one in a hundred took more than 1.41 times its shard's median of that day, and the slowest took 1.60 times. With that spread, 0.72 % of the jobs with a median of 3:30 pass five minutes, 2.67 % at 3:45 and 6.84 % at 4:00.

So Benjamin changed the rule the same day: a job is sized for 3:30, at least 99 of 100 green first-attempt jobs must stay under five minutes, and none may take more than six. The daily budget check fails above 4:00.

Rejected: a median of 3:00 without a late job, because the repo CLI tests probably could not reach it; and 3:30 without a late job, because that could probably never be proved. Rejected: counting the wait for a runner, because it depends on what other branches do. Rejected: the whole run under five minutes, because that needs dropped or delayed checks.
