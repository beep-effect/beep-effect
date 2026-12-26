---
title: "The count of twenty main runs starts after CI divides the CLI tests itself"
date: 2026-12-26
reversal: "Count from the first full main run after #3945 again."
---

Question: Benjamin chose on 2026-12-25 that CI divides the CLI tests during the run. That changes which files each of the fourteen `repo-cli` jobs runs. Should it land before or after the twenty runs of D6?

Answer: before. The five full main runs measured after #3945 met the target, with a slowest job of 174 to 202 seconds, but the count would have to start again after this change. Finishing it first would only cost fifteen more runs. The change also ends the merge conflicts that hold up the code deletion campaign, whose last pull requests change the jobs too. The count starts with the first main run that has this change and those pull requests.

Benjamin ruled on 2026-12-26 on the two campaign pull requests still open then, #3949 and #3953: one that has not merged by 23:23 UTC that day waits until the twenty runs are counted, so that all twenty test the same jobs. Rejected: start the count only after both, or let them merge during it.

Rejected: finish the count first and divide later, because the proof would then describe jobs that no longer exist.
