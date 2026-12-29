---
title: The CI job budget is a daily check that judges finished runs
date: 2026-12-24
reversal: Delete .github/workflows/ci-job-budget.yml, the three JobBudget source files with their test and shard entry, the job-budget import, help line and subcommand in Ci.command.ts, and the three re-exports in Ci/index.ts; no other check reads them.
governs:
  - src/commands/Ci/JobBudget.command.ts#ciJobBudgetCommand
  - src/commands/Ci/JobBudget.ts#ciJobBudgetReport
enforcedBy: []
---

Benjamin ruled on 2026-12-24 that a check fails when a job's median runner time passes four minutes, for every workflow and without a list of exceptions.

The median needs finished runs, so the check runs once a day and on demand. It chooses each workflow's 36 newest finished runs of the last 30 days, for `main` and for pull requests apart, because the same job can run different work on each. A cancelled run takes none of the 36 places. Of those it always reads the last three days, and at least nine runs. It reads the older ones only while a job of those days has fewer than nine measured times, because reading all of them would take a third more GitHub requests and change no verdict. A job's median comes from its nine newest times. A pull request counts once, with its newest run; branches of the same name in two forks are two pull requests. Only first attempts count, from the time a runner starts: the green ones, and those cut off after five minutes or more, or a job that its kill limit ends every time would never be over budget. GitHub calls such a job, and often its whole run, cancelled, so a cancelled run of five minutes or more is read too, except on a pull request, where a new push cancels healthy runs. All its jobs count as listed, but only the cut-off ones are measured. A rerun changes the run's result in GitHub's listing. The listing still decides which runs take the 36 places, but the times of a rerun count by the result of its first attempt, which is read from GitHub on its own. A run started by hand on another branch is not read.

A job is judged from three samples on, and only while a run of the workflow's last three days lists it. Those days count back from the workflow's newest finished run, not from the check, so a slow weekly workflow stays over budget between its runs. A renamed or deleted job so stops counting once the workflow has a finished run more than three days newer than the last one that lists it, and so does a live job that no run needed for that long. When the workflow itself stops running, its jobs count until its runs are 30 days old or its file is deleted. The summary still lists every measured job with its time, and names each job that failed and was never measured. It also names every workflow without a measured job. A listing GitHub answers only in part fails the check.

GitHub serves only the 1,000 newest runs of a listing. When those hold fewer than 36 finished ones while older runs exist, the check reads the successful, failed, timed-out and cancelled runs each in a listing of its own. Without that, a workflow whose runs are nearly all skipped would fail the check every day: on 2026-12-26 Shard Overflow Usage had 715 runs in 30 days, all skipped, and about 40 new ones a day. The check fails when one of those four listings is cut short too.

The check may be red while a job is over budget. It blocks no pull request.

Rejected: a pull-request gate, because it would judge past runs and block changes that did not cause them. Also rejected: judging from the first sample, because one slow runner would then fail the check. Also rejected: dropping a job that the three newest runs left out, because a pull request runs only the shards it needs.
