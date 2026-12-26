---
title: Every job except a deploy is killed at seven minutes
date: 2026-12-25
reversal: Raise the timeout-minutes of the job that needs more and JOB_KILL_LIMIT_MINUTES with it, or delete the test named in enforcedBy to let each job choose its own limit again.
governs:
  - test/ci-job-budget.test.ts#JOB_KILL_LIMIT_MINUTES
  - src/commands/Quality/Tasks.ts#HOSTED_POLICY_CAPTURE_TIMEOUT_MILLIS
  - src/commands/Ci/HeavyAdmission.ts#ROUTE_READ_TIMEOUT
  - src/commands/Ci/WorkflowJobs.ts#CI_RECOGNIZED_KILL_LIMIT_SECONDS
enforcedBy:
  - test/ci-job-budget.test.ts#kills every job that is not a deploy after at most seven minutes
---

Benjamin ruled on 2026-12-24 that every job finishes in under five minutes and that a job is killed at seven. The limits were 10 to 120 minutes before, so a hung job could hold a runner and a pull request for two hours.

The limits went in after the measurements. On 2026-12-25, 2,482 green first attempts were read. Main ran the repo CLI's test shards four or five to a job, and those jobs often took longer than seven minutes; they now run one to a job. Of all other jobs, two took longer: a test shard whose checkout stalled for 347 seconds, which a later attempt at the checkout now cuts short, and a test shard on a slow runner, with 650 seconds against a median of 137.

A killed job stays red and is not run again by itself, because a hang in our own code looks the same as a slow runner. A deploy keeps its longer limit, because stopping one halfway leaves the target half changed. The daily budget check still measures deploys.

A timeout inside a job ends before the job's own limit, so a step that hangs is still named. That holds for one hung step after a setup of up to two and a half minutes, the slowest one measured without a stalled checkout. A docgen package that hangs twice needs a setup under two minutes; after a slower one the log names only its first timeout. GitHub calls a killed job `cancelled`, as it does one that a newer push replaced, so `beep ci failures`, the Yeet monitor and the budget check read a cancelled run that no newer run replaced. In it they take a cancelled job for killed only when it ran for five minutes or more, because one stopped by hand usually ran for less. Accepted limits: a job whose own limit is one or three minutes is not seen as killed, and the stack trunk check cannot tell the two apart, so a killed job on main says nothing there.

Rejected: a limit per job close to its median, because one slow runner would then stop a healthy job.
