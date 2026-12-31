---
title: Use same-repository pull request events for queue withdrawal
date: 2026-12-31
reversal: Stop queue admission and disable the withdrawal workflow before restoring the previous trigger.
---

Use labeled and enqueued pull request events without changing the public
repository's Actions policy. The merge commit supplies the workflow, so
verify its contents during the isolated rehearsal. Limit the job to
same-repository heads with job-scoped contents and pull request write
permissions, no additional secrets and no checkout. Retain the independent merge-group hold check on main for
forks and for changes to the candidate workflow. A successful no-op is
insufficient evidence of withdrawal.
