# Review lock repair rehearsal

The local rehearsal used the Review domain from `c308a8f`, Vitest 5.1.2
and the existing dependency installation. It exercised the revision checks,
regression restoration and report generation from the replay action in a
disposable Git repository. It did not dispatch a hosted workflow or change
a live finding.

## Reproduction

1. In a synthetic repository, remove the locked-state rejection from
   `RecordVerdict.command.ts` and commit that version on main.
2. On a repair branch, restore the guard and replace the regression file
   with a top-level throw. This makes using the candidate's test observable.
3. Run the action's revision checks on main. Check out each target, restore
   the failing revision's test, run the isolated schedule and decode the
   report output. The simulated finding number is 7.
4. Squash the repair into the synthetic main. Repeat the candidate replay
   with the new main commit as both base and target.
5. Pair each candidate report with the original in
   `.beep/model-nightly/{replay,candidate}.json` and run
   `bun run beep quality verify-lock-repair`. Repeat with a setup failure
   as the original report.

## Observations

The test recorded a verdict at 300, locked batch A at 400 and attempted
the same item at 500. Both successful comparisons used that full schedule.

| Target | Isolated test | Final outcome | Paired verifier |
| --- | --- | --- | --- |
| Failing main | 1 failed | `["VerdictRecorded"]` | Original evidence |
| Repair branch | 1 passed | `BatchAlreadyLocked` | Accepted |
| Squashed main | 1 passed | `BatchAlreadyLocked` | Accepted |
| Missing test setup dependency | 0 tests executed | No trace | Rejected |

The local run called the command's `verifyLockRepair` function with separate
report directories. The setup failure also exited with code 1, so the exit
code alone would have mistaken a runner problem for a counterexample.

## Dispatch after main advances

The workflow test advances synthetic main by one more commit after the
repair. It executes the action's revision check against that checkout.
The exact repair passes in `landed` mode and fails in `repair` mode.
Closing runs also fail for a candidate before the failure, the failing
commit itself or a commit ahead of main. The merge reader rejects a
successful `Review landed` run even when all three identifiers match.
