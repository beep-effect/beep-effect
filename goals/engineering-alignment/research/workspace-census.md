# Workspace changes through #4186

At `da1a6479295`, all 65 [baseline workspaces](inventory/workspaces.tsv)
from `f5b5c814efa` still have the same manifest names and directories.
Nine additional workspaces bring the total to 74. The 235 original
non-development dependency pairs remain. The [37 additions](workspace-changes.tsv)
bring the total to 272. These counts describe declarations. They cannot
establish that a consumer has switched implementations.

## Direct consumers of the nine additions

All package names in this table use the `@beep/` scope.

| Directory | Package | Declared non-development consumers |
| --- | --- | --- |
| packages/intake/contract | intake-contract | intake-domain |
| packages/intake/domain | intake-domain | intake-host, practice-service |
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
`Commands.ts`. The server binds `VerdictLog` to `verdicts.jsonl` in
`packages/law-practice/server/src/ReviewFiles/ReviewFiles.layer.ts`.
The Review Host tests therefore establish synthetic recovery separately
from application writer selection.

In Practice Service, `src/hub/Layer.ts` routes `review_record_verdict` and
`review_lock_batch` through `ReviewHubLive` to `ReviewQueueLive`. In the
law-practice use cases, `ReviewHub.service.ts` forwards both operations to
the queue. Both commands in `ReviewQueue.service.ts` read the existing rows
and append through the same `VerdictLog`. The service caches its store
layer in `Serve.ts`. This shares a store within the process and provides
no evidence of fencing across processes.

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
