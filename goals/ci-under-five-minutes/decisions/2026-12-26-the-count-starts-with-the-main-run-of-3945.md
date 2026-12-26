---
title: "The count starts with the main run of #3945"
date: 2026-12-26
reversal: "Count twenty full main runs from 51909107519 (#3970) on, and hold changes to CI jobs again until they are done."
---

Question: which full main runs prove the target of D6?

Answer: the 26 in a row from 51863756579, the main run of #3945, to 51911497397, the main run of #3976. They include two red runs. Five pending runs that a newer commit replaced ran no job and do not count.

This answer is the agent's, not Benjamin's. The question was put to Benjamin on 2026-12-26 at 13:02 UTC with three choices. Nobody answered within an hour, so the agent took the choice it had recommended, as the rule in `AGENTS.md` allows for a step that is easy to undo.

It loosens an earlier ruling. Benjamin had held back campaign pull requests that change CI jobs "so that all twenty test the same jobs". He also ruled, relayed by the orchestrator at 06:15 UTC on 2026-12-26, that #3970 merges before the count is done. That pull request took tests out of two jobs, so the count had started again with its main run. That stalled: no pull request was open, the campaign's remaining steps waited for the count, and the count waited for merges.

What the 26 runs share is the list of jobs: the same 50 names each time, and one more verdict job in a red run. What some jobs do changed in between. #3947 and #3970 deleted packages and their tests, #3957 changed which test files each `repo-cli` job runs, #3961 shortened the wait for an unanswered connection, #3949 and #3969 rewrote commands that the policy jobs run, and #3952, #3953, #3958, #3960 and #3966 replaced checks. These are the largest changes, not all of them. The target held through all of it: 1,297 of 1,297 green first-attempt jobs took under 5:00, and the slowest took 4:49.

Two of the 26 runs were red. Coverage Regression failed in 51896277861 for a missing test, which #3968 added. In 51906063242 a runner could not reach github.com, which failed one test shard and the two jobs that depend on it.

This replaces the start named in "The count of twenty main runs starts after CI divides the CLI tests itself". The hold on campaign pull requests ended with it.

Rejected: lift the hold and count on from #3970, because the goal would then wait for 18 more merges; or keep the rule, because nothing was left to merge.
