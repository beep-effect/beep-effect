# Workspace changes through #4291

At `0713810b8b9`, all 65 [baseline workspaces](inventory/workspaces.tsv)
from `f5b5c814efa` still have the same manifest names and directories.
Nine additional workspaces bring the total to 74. The 235 original
non-development dependency pairs remain. The [38 additions](workspace-changes.tsv)
bring the total to 273. These counts describe declarations. They cannot
establish that a consumer has switched implementations.

In #4276 the law-practice server and use cases added Intake Domain. The server
reads `DocketIntakeState` in `DocketIntake.store.ts`. The use cases read
`DocketIntakeOutcome` and `DocketCandidateDate` in `DocketQuestions.schemas.ts`.
In #4278 Matters Domain added `@beep/text` for `SourceTextIdentity` in
`Access/values/MatterScope.value.ts`. These three pairs account for the
increase from 270 at #4268 to 273 at #4291.

The earlier census at `da1a6479295` counted 272 pairs. In #4229, Matters
Contract and Matters Domain each removed their direct dependency on
`@beep/identity`. Both pairs were additions since the baseline.

## Direct consumers of the nine additions

All package names in this table use the `@beep/` scope.

| Directory | Package | Declared non-development consumers |
| --- | --- | --- |
| packages/intake/contract | intake-contract | intake-domain |
| packages/intake/domain | intake-domain | intake-host, law-practice-server, law-practice-use-cases, practice-service |
| packages/intake/host | intake-host | practice-service |
| packages/matters/contract | matters-contract | law-practice-server, law-practice-use-cases, matters-domain, matters-host |
| packages/matters/domain | matters-domain | law-practice-server, law-practice-use-cases |
| packages/matters/host | matters-host | law-practice-server |
| packages/review/contract | review-contract | intake-host, practice-service, review-domain |
| packages/review/domain | review-domain | review-host |
| packages/review/host | review-host | None |

Practice Service imports Intake Domain, Intake Host and Review Contract
in `apps/practice-service/src/docket/Questions.ts`. It declares Review
Domain and Review Host as development dependencies for
`apps/practice-service/test/VerdictRollback.test.ts`. That test exercises
synthetic recovery. It cannot prove a running service uses the new writer.

The service still builds `makeReviewFilesLayer` in `Serve.ts` and
`Commands.ts`. The server defaults to `verdicts.jsonl` in
`packages/law-practice/server/src/ReviewFiles/ReviewFiles.layer.ts`.
Serve passes an optional `wiring.verdictLog` for synthetic journal tests.
Commands uses the default. The tests establish synthetic recovery separately
from application writer selection.

In Practice Service, `src/hub/Layer.ts` routes `review_record_verdict` and
`review_lock_batch` through `ReviewHubLive` to `ReviewQueueLive`. In the
law-practice use cases, `ReviewHub.service.ts` forwards both operations to
the queue. Both commands in `ReviewQueue.service.ts` read the existing rows
and append through the same `VerdictLog`. The service caches its store
layer in `Serve.ts`. The file writer also opens
`verdicts.jsonl.lock` exclusively before comparing history and appending
under the same claim. A competing writer cannot append while the claim
exists. A crash can leave the claim in place and block further writes.

## Synthetic writer checks

At `7fb7929f000`, run these commands from the repository root.

```sh
(cd packages/law-practice/server && bun run beep:test test/ReviewFiles.test.ts)
(cd apps/practice-service && bun run beep:test test/VerdictRollback.test.ts)
```

All 18 file-store tests and nine rollback tests passed. The file-store
suite rejects stale judgments and locks and checks that a failed claim
removal preserves the synced verdict. The rollback suite interrupts a
separate process at the partial, before and after checkpoints. It checks
that neither writer can proceed during recovery and that the original
queue can read the sealed export and resume numbering. These tests use
synthetic histories. The service still selects the file queue by default.

## Intake and Matters bindings

Intake Domain uses the Intake contract in `Docket/MessageStatus.query.ts`
and `Docket/Docket.state.ts`. Practice Service provides the Review
receiver to `reviewSubmissionLayer` in `docket/Questions.ts`.

The law-practice server supplies `documentMentions(db)` from Matters Host
in `packages/law-practice/server/src/PracticeKg.matter-lookup.ts`.
The server and use cases still depend directly on Matters Domain.
Verify access checks and the remaining consumer boundaries against the
[acceptance contract](../SPEC.md).

## Reproduce the comparison

For each revision, read the root manifest with `git show` and expand its
workspace entries against `git ls-tree -r --name-only` at that revision.
Match each star to one directory segment. Require at least one tracked
package manifest per entry and unique package names. Compare the baseline
name and directory pairs to the first two inventory columns, then compare
them to the later revision.

For each member combine the keys of `dependencies`, `optionalDependencies`
and `peerDependencies`. Keep only other workspace names and deduplicate
ordered consumer and dependency pairs. Subtract the baseline set from the
later set to reproduce the TSV. Reverse the subtraction to check removals.
