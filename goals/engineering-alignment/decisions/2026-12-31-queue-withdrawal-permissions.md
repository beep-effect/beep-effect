---
title: Scope contents write access to the queue withdrawal job
date: 2026-12-31
reversal: Stop admissions, park the lab at zero, revert the job permission and workflow pin together, and withdraw held entries manually.
---

[Run 52961008125](https://github.com/beep-effect/beep-effect/actions/runs/52961008125/job/163973565719)
could read the held entry with pull request write access alone, but GitHub
denied the dequeue mutation. [Turboembed](https://github.com/ai-pipestream/turboembed/pull/3114)
observed the authorization failure disappear with contents write access.
[OSAC CI](https://github.com/osac-project/osac-ci/pull/111) also needed that
permission with an app token that could write merge queues.

Grant `contents: write` alongside `pull-requests: write` only to the withdrawal
job. Keep workflow permissions empty by default and leave repository settings
unchanged. The job excludes forks, uses one pinned action, checks out nothing
and reads event values as data. Verify the exact workflow blob before lab
admission. Require a matching withdrawal receipt and an independent queue
read before enabling the queue on main.
