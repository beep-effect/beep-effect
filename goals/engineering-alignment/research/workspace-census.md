# Workspace changes through #4176

At `7f3b0c4b8dc`, all 65 [baseline workspaces](inventory/workspaces.tsv)
from `f5b5c814efa` still have the same manifest names and directories.
Seven additional workspaces bring the total to 72. The 235 original
non-development dependency pairs remain. The [30 additions](workspace-changes.tsv)
bring the total to 265. These counts describe declarations. They cannot
establish that a consumer has switched implementations.

## Direct consumers of the seven additions

All package names in this table use the `@beep/` scope.

| Directory | Package | Declared non-development consumers |
| --- | --- | --- |
| packages/intake/domain | intake-domain | intake-host, practice-service |
| packages/intake/host | intake-host | practice-service |
| packages/matters/contract | matters-contract | law-practice-server, law-practice-use-cases, matters-domain |
| packages/matters/domain | matters-domain | law-practice-server, law-practice-use-cases |
| packages/review/contract | review-contract | intake-host, practice-service, review-domain |
| packages/review/domain | review-domain | review-host |
| packages/review/host | review-host | None |

Practice Service imports Intake Domain, Intake Host and Review Contract
in `apps/practice-service/src/docket/Questions.ts`. It declares Review
Domain and Review Host as development dependencies for
`apps/practice-service/test/VerdictRollback.test.ts`. That test exercises
synthetic recovery. It cannot prove a running service uses the new writer.

The law-practice server still hosts Matters lookup in
`packages/law-practice/server/src/PracticeKg.matters.ts`. Both that file
and `packages/law-practice/use-cases/src/PracticeKg.tools.ts` import the
Matters contract. There is no independent Matters host workspace or Intake
contract workspace at this revision. Keep those boundaries open in the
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
