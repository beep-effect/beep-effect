---
title: Preserve the original host platform and architecture reference keys
date: 2026-12-30
reversal: Restore the registry imports and wildcard maps, remove the private Utils composer and regenerate aliases with tsconfig-sync. Keep the compatibility test.
---

FileSystem and TestDouble derive their schema identifiers from the Utils
identity. HostProcess predates its move from Repo Utils. Its platform and
architecture references still use the original `@beep/repo-utils/HostProcess`
prefix. Preserve both complete keys as literals. Deriving them from the
current package would silently ignore overrides installed under the previous
keys. The test provides distinct fixture values through independently
constructed references and reads them through the current public API.

Against `af0154a773f`, all 511 runtime export entries across the 19 source
leaves matched by module, name, schema identifier, string key and literal
tag. The Node-targeted Bun build of those leaves included neither the
identity package barrel nor the registry in its input graph.

The Array and Equal leaves still re-export their corresponding Effect
modules. Effect marks `isCanonicalArrayIndex`, `isOutOfBounds`,
`makeCompareMap` and `makeCompareSet` internal and omits them from its
declarations. Keep those four in the runtime comparison. The declaration
consumer accepted the remaining 507 entries, all 20 public paths and a
separate named import of `UnstubbedMemberError`. It rejected both a direct
import of the private module and a named import of its composer from
TestDouble. Source and publish map probes with placeholder files, shared
TypeScript paths and Vitest aliases each resolved 20 paths and refused the
private module and a hypothetical future file.
