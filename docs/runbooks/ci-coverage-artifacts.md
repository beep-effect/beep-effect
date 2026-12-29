# CI coverage artifacts

The Check workflow collects coverage during its existing unit test executions.
Its coverage comparison job validates those reports, merges the repo-cli test
shards and runs the existing regression comparator. It does not execute tests
or regenerate the baseline.

## Producers

Read the current partitions from the [workflow](../../.github/workflows/check.yml)
and the CLI partition plan. A sharded package uses `vitest.timings.json` to
distribute files. New tests start at the average duration. Update uneven
shards with `bun run beep ci partitions rebalance --write --run <id>` using
a green main run. Verify with `bun run beep ci partitions rebalance --check`.

Each partition uploads its own reports from `.beep/ci-coverage/`. When a
report is missing, inspect the producer's test outcome and upload step
before interpreting a regression. An absent report cannot prove coverage.

## Comparison

The workflow downloads the run's unit-partition artifacts into separate
directories and runs the comparator below. The expected identities are derived
from `CiLanePartitions.ts` and `CiCoverage.ts`: the comparator plans the
coverage owners itself and assigns them to partitions. A partition must supply
a manifest exactly when that assignment gives it at least one package. A
partition with none may be absent, because the plan did not allocate it, and a
manifest it does supply is validated as before. A partition with expected
packages and no manifest fails as `missing producer partitions`, which turns a
plan that left out needed work into a red Coverage Regression.

```sh
bun run beep ci lane coverage --compare-only \
  --coverage-input .beep/ci-coverage-inputs
```

Use the same affected/base options as the producer jobs. The validator binds
artifacts to the tested checkout SHA, immutable base SHA and workflow run ID.
Check passes the event payload's PR base SHA explicitly to every producer and
the consumer, including affected-scope planning. Push runs retain full scope and
use the executed SHA as their identity base. Fetching a newer main tip therefore
does not change the comparison contract. A PR's synthetic merge SHA can differ
from its branch head.

Partial reruns download the run's artifacts into separate attempt directories.
For each partition, the validator selects the newest producer attempt no later
than the consumer, requiring every other identity and assignment field to match.
Future attempts, duplicate partition/attempt manifests and invalid newer evidence
fail closed. The Test Unit dependency must succeed.

The validator also checks expected packages, invocations, runtimes, shards, test
and source inventories, digests and successful test completion. Missing, stale
or inconsistent evidence fails the comparison.

The merger combines raw maps in Istanbul's counter format before calculating percentages.
Adding or averaging the summaries from the repo-cli shards would lose the
relationship between their complementary executed branches. Unexecuted source
files remain part of the report. A source with no instrumentable units requires
both a restricted syntax check and evidence from the real instrumenter. This
includes type barrels and empty classes without methods, fields or static
blocks. Zero instrumentable units do not imply that evaluating imports or a
class's base expression has no runtime effects. Such files retain their genuine
zero counters; they are not assigned invented 100% coverage.

V8 can also report zero units for an immutable alias of an imported member.
Such an entry must already be present in the raw report, match the restricted
import-alias syntax, and independently produce zero units through the actual
configured V8 provider. An executable initializer still fails validation.

A V8 entry may be missing from one shard's report only when that shard's sealed
manifest lists the source as left out. The collector fails when no shard of the
package reported the source. A package that runs in one piece must report every
configured source itself.

The existing package/per-file floors, minimums and ratchet remain authoritative.
Report consumption does not authorize writing or weakening the baseline.
