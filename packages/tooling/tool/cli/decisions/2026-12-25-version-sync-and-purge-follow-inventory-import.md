---
title: version-sync and purge follow the ones in inventory-import
date: 2026-12-25
reversal: Restore src/commands/VersionSync and src/commands/Purge from the parent of the commit that added this file.
governs:
  - src/commands/VersionSync/VersionSync.task.ts#checkVersions
  - src/commands/VersionSync/VersionSync.places.ts#compareVersions
  - src/commands/Purge/Purge.command.ts#purgeCommand
enforcedBy:
  - test/version-sync.test.ts#refuses and rewrites $place
  - test/version-sync.test.ts#refuses $place and leaves it to a person
  - test/purge-security.test.ts#removes the outputs of the root and its workspaces and keeps every other file
---

Both commands follow inventory-import at commit `e136b2e2fab85c53678364ff600107719a10e68f`. From `packages/tooling/tool/cli/src/commands/` these files were rewritten for this repository:

- `VersionSync/VersionSync.command.ts` and `VersionSync/VersionSync.task.ts` became the files of the same names, `VersionSync.places.ts` and `VersionSync.upstream.ts`.
- `Purge/Purge.command.ts` and `Purge/PurgeOutputs.data.ts` became `Purge/Purge.command.ts`.

A version is one row in a table: which files, which pattern, which source. The supported `tsrs` versions come from the installed `@effect/tsgo`, so the hosted step checks that pair without network.

Rejected: looking up the newest Bun, Node and Docker releases. No job ran it, and `deps:update` moves the packages.
