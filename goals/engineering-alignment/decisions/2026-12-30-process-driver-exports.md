---
title: Keep process capture and Git helpers private
date: 2026-12-30
reversal: "Restore the prior source and publish maps, remove the test paths and regenerate aliases before reintroducing any internal subpath."
---

Commands and Git use their internal modules to implement bounded output,
parsing and execution. Only the owning packages' tests and examples used
their internal subpaths in the tracked tree. Block these paths in both
export maps. Give the test projects exact paths for capture, parsers and
run. This removes six previously resolvable implementation paths. Public
callers retain Run.collect and the Git service.

## Consumer checks

For each driver below, stage its source map with source files and its
publish map with emitted declarations in separate consumer projects.
Use strict TypeScript with bundler resolution, Node and Bun ambient types,
and no workspace paths. Import the public name from the package root in
a positive fixture. In a separate negative fixture, try the internal path
and the helper name from the public module.

| Driver | Public name and module | Internal module | Helper |
| --- | --- | --- | --- |
| Commands | Run | internal/capture | collectBounded |
| Git | Git | internal/run | runCollected |
| GitHub Actions | ActionOutputs | internal/runnerFile | delimiterFor |

Both positive fixtures compiled. Each negative fixture returned three
missing-module diagnostics and three missing-export diagnostics. A separate
Node resolver probe placed files at every target in each map. It resolved
the roots and public paths 30 times and rejected all 18 internal requests
with ERR_PACKAGE_PATH_NOT_EXPORTED. This tests package resolution.
Explicit public entries replace the three workspace wildcard aliases. A separate
consumer using the generated root paths previously accepted all three private
imports. It now reports TS2307 for each while resolving the three public
modules. Only the owning Vitest projects alias helpers used by their tests.

Commands passed 136 unit tests. Git passed 663 unit and 76 integration
tests. Both passed package verification and the regenerated workspace
aliases passed a second synchronization check.
