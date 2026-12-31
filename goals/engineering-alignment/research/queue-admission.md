# Merge queue admission rehearsal

The admission command and two workflows have separate responsibilities.
The command reads the rules for main twice and binds admission to the
requested commit. On a queued branch the review window can end early when
Greptile identifies that commit. A successful enqueue reports a position.
Only the subsequent merge event proves that the change landed.

The withdrawal workflow runs on same-repository pull requests targeting
`main` or `queue-lab`. It requests write access to contents and pull requests
for the withdrawal job and performs no checkout. It checks current labels on enqueue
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

## Hosted rehearsal on queue-lab

On 31 December 2026, [#4292](https://github.com/beep-effect/beep-effect/pull/4292)
exercised the hold on a synthetic pull request. All times below are UTC.

The CLI admitted head `2dd93b7` at position one after the review window.
The [first withdrawal](https://github.com/beep-effect/beep-effect/actions/runs/52961008125/job/163973565719)
failed at the dequeue mutation and required manual removal.
[#4300](https://github.com/beep-effect/beep-effect/pull/4300) corrected the
job permissions. The second attempt used head `cf5d2ff` and the corrected workflow.

| Time | Observation |
| --- | --- |
| 12:52:42 | The pull request entered the lab queue. |
| 12:53:23 | The [group job](https://github.com/beep-effect/beep-effect/actions/runs/52968101750/job/163997205875) started on candidate `aed127f`. |
| 12:53:29 | The pull request received `owner-merge-hold`. |
| 12:53:36 | GitHub Actions removed the entry. The [withdrawal job](https://github.com/beep-effect/beep-effect/actions/runs/52968168424/job/163997315315) verified that it was gone. The pull request stayed open. |
| 12:53:55 | The hold was removed. |
| 12:54:02 | A separate admission put the same head back in the queue. |

The readmitted change landed on `queue-lab` as `8a58371`. Its tree matched
`cf5d2ff`. The withdrawal workflow at that landing and on `main` at
`e6c920b` had the same blob, `9f4ce72`. The final ruleset readback matched
the saved name, target, enforcement, conditions, bypass actors and rules,
including the original zero value for `max_entries_to_build`.

The lab required only `queue-lab-gate`. This exercise proves withdrawal
during a running check. It leaves the final interval after the last hold
read and the three required checks on a main candidate unverified.

## Remaining hosted evidence for main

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
