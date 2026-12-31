---
title: "Check pinned Alchemy RPC declarations with a strict consumer"
date: 2026-12-30
reversal: "When an unpatched pin passes the consumer, remove the domain patch and its Bun entries together and rerun the frozen install and vendor checks."
governs:
  - package.json#patchedDependencies.@alchemy.run/domain@vendor/alchemy/alchemy.run-domain-d9b514b.tgz
enforcedBy:
  - packages/tooling/tool/cli/test/ci-lane.test.ts#always checks workflow policy, catalog usage, home paths, decision pointers, coverage owners, the Alchemy vendor pin, shadcn lint and the repo-wide scans
---

At d9b514b the [strict consumer](../vendor/alchemy/README.md#domain-declaration-check)
reported ten RPC payload constraint errors and two optional property errors.
The patch describes the field objects as struct schemas and allows omitted
query success and view state schemas. It leaves runtime code unchanged.

Ends when: a fresh frozen install without the patch passes
`bun run tsrs -p vendor/alchemy/tsconfig.consumer.json`. Remove the patch,
manifest entry and decision together. Refresh the lockfile and run
`bun run config-sync`. If a repin still needs the patch, update the archive
under `governs` and regenerate the projection.
