# Merge queue admission rehearsal

The admission command and two workflows have separate responsibilities.
The command reads the rules for main twice and binds admission to the
requested commit. On a queued branch the review window can end early when
Greptile identifies that commit. A successful enqueue reports a position.
Only the subsequent merge event proves that the change landed.

The withdrawal workflow uses the base branch workflow with a scoped
pull request token and no checkout. It checks current labels on enqueue
and on application of the hold label. Gate independently reads membership
and labels after the shard verdict. This covers delayed delivery of the
withdrawal event during checks. The last read and GitHub's eventual merge
are separate operations. A hold racing that final interval still needs
a hosted exercise. Keep groups to one pull request per candidate because
the queue ref identifies one pull request.

## Local evidence

Run the following in the repository CLI package.

```sh
bun run beep:check
bunx --bun vitest run test/ci-gate-job.test.ts test/ci-runner-security.test.ts test/pr-merge.test.ts test/pr-merge-decision.test.ts
```

The workflow tests execute the embedded scripts with synthetic responses.
They check that the withdrawal mutation uses the pull request ID and that
a remaining queue entry fails verification. Gate rejects a mismatch in the
event ref, candidate or base, missing membership, an unreadable label cursor
and a hold on a later page. Admission tests exercise a stale review, another
bot, a late hold, a changed rule, an unresolved thread and an absent mutation
result. The read-only ruleset check compares required context names only.

## Hosted evidence still required

1. Verify the merged workflows on the default branch. Preserve the complete
   original ruleset privately and compare it again before applying any change.
   Keep existing required checks and bypass restrictions intact.
2. Check that Gate, Secret Scanning and Security report on the same synthetic
   candidate. Record the run, candidate, base, PR head and actual landing.
3. Exercise a held PR before enqueueing and again during a build. Verify the
   latter leaves the queue and never reaches main. Confirm that removing the
   hold alone does not enqueue it. Check token permissions and event delivery.
4. If a required check does not report or a hold fails, stop admission and
   restore the saved ruleset after checking for intervening edits. Verify
   the restored rules and required checks before returning to direct merges.
