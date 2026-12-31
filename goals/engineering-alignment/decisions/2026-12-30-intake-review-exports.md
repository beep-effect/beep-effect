---
title: Preserve nested Intake and Review module paths explicitly
date: 2026-12-30
reversal: Restore the wildcard exports in the five manifests and regenerate workspace aliases.
---

Consumers import commands, queries, events and projections by their full
module paths. Name all current public modules in the Intake domain and host
and the Review contract, domain and host. Keep both root and index entry
points. A new implementation file can now stay private without changing
the paths of existing consumers.

## Verification against emitted modules

On base `5a1f52d83f7` the normal package build emitted only declarations.
For a separate runtime check, compile each of the five package projects
with `tsrs -p <project> --emitDeclarationOnly false --outDir <isolated-dist>
--tsBuildInfoFile <isolated-info>`. Stage the outputs under each package's
`dist` in a temporary consumer's `node_modules`. Use `publishConfig.exports`
as the staged manifest's export map. Keep the five packages together and
link their remaining dependencies from the checkout.

Bun 1.5.0 loaded 67 named modules by package specifier and each of the five
roots. Each root returned the same namespace as its index. Across the named
modules, all 189 records matched the source inventory by package, relative
module, export name, schema identifier, service key and literal tag where
present. Adding actual JavaScript files for `future-module`,
`Question/commands/Future.command` and `internal/identity` under every
staged `dist` still left all 15 subpaths inaccessible.

This exercises module routing and exported identities. It does not verify
a registry upload or an independently installed dependency graph.

## Isolated consumer

A second check compiled all 14 Beep packages in the runtime dependency
graph. Each local tarball contained the emitted files and a manifest with
the published map, concrete workspace and catalog versions, and no scripts
or development dependencies. The consumer used local overrides for these
archives and the repository's vendored Alchemy archives.

Install with Bun's isolated linker and lifecycle scripts disabled. Repeat
in an empty directory with only the archives, consumer manifest, lockfile
and probe, adding `--frozen-lockfile`. Both installs produced 83 packages.
All 293 symbolic links in the second installation resolved inside it.
With automatic installation disabled, both runs matched the 189 records
across 72 imports and rejected all 15 unlisted paths. This verifies local
archives with the selected dependency versions. No registry release was
created or tested.
