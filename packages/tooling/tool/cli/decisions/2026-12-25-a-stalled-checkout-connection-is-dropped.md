---
title: A checkout drops a stalled connection and starts again on a new one
date: 2026-12-25
reversal: In check.yml, heavy-admit.yml, heavy.yml and shard-overflow.yml delete each "Checkout repository again" step and the id, continue-on-error and env lines of the step before it, then delete the test named in enforcedBy, CHECKOUT_RETRY_WORKFLOWS with its pointer and this file, and lower the step positions in test/ci-docs-job-admission.test.ts by one.
governs:
  - test/ci-runner-security.test.ts#CHECKOUT_RETRY_WORKFLOWS
enforcedBy:
  - test/ci-runner-security.test.ts#checks out again on a new connection when Git gives up on a stalled one
---

On 2026-12-25, 17 of 2,435 checkouts in 63 Check and Heavy Admit runs took 72 to 347 seconds. The others took at most 29. Within a minute of each slow one, 11 to 62 other checkouts started and at most one of them was slow too, so the fault lay with one connection and not with GitHub as a whole. Six stalled in the fetch, ten in the download of the files, and one in both. Such a stall alone takes a job past five minutes.

Git now drops a connection that stays under 1 MB/s for 20 seconds. The logs do not show whether the slow ones stopped or trickled. In 12 logs each slow phase averaged 113 to 280 kB/s, and a healthy one several MB/s, so this limit catches both. `actions/checkout` retries a failed fetch itself, but not a failed download of the files, so a second step checks out again whenever the first one fails. That second step has no speed limit: a slow day at GitHub makes it slow, as before, and not red.

Every other workflow keeps its plain checkout, and none holds more than three. The two that run most often, Fleet Missed-Event Check and Rerun Runner Loss, took at most 80 seconds a job in 110 jobs, and no pull request waits for them.

Rejected: a time limit of one minute on the step, because the runner then kills the action but not its Git process, which could still write to the checkout. Also rejected: a shallow clone, because an affected run needs the merge base.
