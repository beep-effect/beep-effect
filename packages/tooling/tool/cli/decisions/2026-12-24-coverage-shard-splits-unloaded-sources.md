---
title: the shards of one package divide the sources no test loaded
date: 2026-12-24
reversal: Return only `--coverage.provider=${entry.provider}` from coverageProviderArguments, delete CiCoverage.shardProvider.ts, and make sourceInventory fail again on any V8 source a report omits.
governs:
  - src/commands/Ci/CiCoverage.shardProvider.ts#ShardCoverageProvider
  - src/commands/Ci/CiCoverage.ts#coverageProviderArguments
enforcedBy:
  - "test/ci-coverage-shard-provider.test.ts#gives the same merged report as shards that each report every source, in shared and in isolated workers"
  - "test/coverage-artifacts.test.ts#rejects a V8 source that no shard reported"
---

Vitest's V8 provider writes a zero for every configured source that no test
loaded, and transforms each one to do so. Every shard of a package repeated
that work for the same files. In a local run of one repo-cli test file it took
about 36 of the 42 seconds spent on coverage.

Each shard now reports the sources its tests loaded and the others whose path
hash falls on its index. The merged report is the same, because a zero adds
nothing to another shard's counts. A shard lists what it left out, and the
collector fails when no shard reported a source.

Rejected: one shard that reports every unloaded source, which makes that
shard the slowest and so sets the time of the lane.
