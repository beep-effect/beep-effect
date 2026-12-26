---
title: A hosted job gives up on an unanswered connection after 20 seconds
date: 2026-12-26
reversal: In check.yml, heavy-admit.yml and shard-overflow.yml delete each step that sets net.ipv4.tcp_syn_retries, then delete CONNECT_LIMIT_WORKFLOWS with its pointer, its assertion and this file, and lower the step positions in test/ci-docs-job-admission.test.ts by one.
governs:
  - test/ci-runner-security.test.ts#CONNECT_LIMIT_WORKFLOWS
enforcedBy:
  - test/ci-runner-security.test.ts#checks out again on a new connection when Git gives up on a stalled one
---

Three of 16,338 checkouts between 12:00 UTC on 24 December 2026 and 02:30 UTC on 26 December never got an answer from GitHub. Git reported "Failed to connect to github.com port 443" after 132 to 135 seconds, and in two of the three the next attempt failed the same way. The checkouts took 225, 316 and 321 seconds and the jobs 289, 540 and 375.

The speed limit of `a-stalled-checkout-connection-is-dropped` starts only once a connection is open, and Git has no setting for the time before that. Linux decides it: with its default of six retries it gives up after about 134 seconds. The step before each hosted checkout lowers that to three retries. In a network namespace that answers nothing, `git ls-remote` then gave up after 19.6 seconds. `actions/checkout` retries a failed fetch twice, 10 to 20 seconds apart, and the second checkout step does all of that again, so a job still tries for more than two minutes in all.

The setting holds for the whole job, so its downloads give up as early. If GitHub ever refuses it, the step fails without failing the job, and the default stays.

All three failures were on GitHub's own runners. The fleet's runners had none, so the step skips itself there and `heavy.yml` does not have it. The other workflows run too rarely for this to matter.

Rejected: a time limit on the checkout step, for the reason given in `a-stalled-checkout-connection-is-dropped`.
