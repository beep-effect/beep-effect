---
title: yeet ready warns about threads only the author has commented on
date: 2026-12-24
reversal: Remove `onlyAuthorThreads` from `YeetReadyPullRequestRead` so the flip needs `threads-resolved` again.
governs:
  - src/commands/Yeet/internal/ReadyGate.ts#decideYeetReadyGate
  - src/commands/Yeet/internal/MergeReadiness.policy.ts#onlyAuthorThreadsOutstanding
  - src/commands/Yeet/internal/ReviewThreadState.ts#isAuthorOnlyReviewThread
enforcedBy:
  - test/yeet-ready-author-threads.test.ts#flips the draft while the merge verdict still fails on the thread
---

`yeet ready` refuses while a review thread is unanswered, because a reviewer's open question means the content is not final. The yeet skill also tells owners to stop a merge by opening a review thread on their own pull request. The two rules met on #3298: the hold had to be resolved so the draft could be flipped, then opened again, and the pull request was unprotected in between.

Marking a pull request ready does not merge it. The flip now prints a warning, and does not refuse, when every outstanding thread is unresolved and has comments from the pull request's author alone. The merge gate and the `threads-resolved` merge criterion are unchanged and still block on every open thread, holds included.

The rule reads who commented, never what they wrote. One comment by anyone else, a bot comment, a deleted account, a truncated comment list or an unknown pull request author keeps the refusal. A pull request opened by a bot therefore still refuses.

The cost is a shared login. Agent reviewers in this repository often post under the pull request author's login, and their findings then look like holds. The flip will often only warn about a real finding, and the merge gate is the only step that stops it. The warning prints each thread so the owner can answer findings before the flip.

Rejected: a marker word or label for holds, because comment text is not a control signal and a label added after `ready-for-heavy` starts a Heavy Admit run that skips its jobs.
