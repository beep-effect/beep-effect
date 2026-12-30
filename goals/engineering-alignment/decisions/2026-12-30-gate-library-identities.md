---
title: Keep gate recording and execution identities private
date: 2026-12-30
reversal: Restore the registry imports and wildcard maps in both libraries, remove the local identity modules and test alias, then regenerate shared aliases with tsconfig-sync.
---

Gate record and gate run only need their own identifiers. Derive each from
the identity root to avoid loading the workspace registry. Name each public
module explicitly so adding a file cannot expand the public API. Keep the
test service on its existing key by giving the gate run test project a
single alias for its own identity module.
The in-memory history backend alone constructs StoredObservation. Keep its
schema and identifier there and drop the unused module export. Examples
import each private composer relative to its own module.

## Evidence

Against `af0154a773f`, enumerate exports of every top-level source module
including each index. Compare the package, filename, export name, resolved
schema identifier, string key and literal tag. All 247 entries matched,
including 127 identifiers, 12 keys and 14 tags counting re-exports.

For both source and publish maps, resolve package roots and module paths in
isolated layouts with placeholder files. Each accepted 25 public requests
and rejected four internal paths and two hypothetical new modules. Shared
TypeScript and Vitest aliases agreed. An isolated TypeScript consumer of
the emitted declarations accepted those 25 public paths plus named imports
of `GateName` and `GateRunRequest`. It rejected the four internal paths
and both attempts to import private identities through public modules.
