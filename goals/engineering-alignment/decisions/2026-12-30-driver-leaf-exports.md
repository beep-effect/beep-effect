---
title: Name driver library paths explicitly and keep the outbox executable private
date: 2026-12-30
reversal: Restore both previous export maps and registry imports, remove the private composers and regenerate aliases with tsconfig-sync.
---

HubSpot, libpff, M365, M365 MCP, OCCT, PDF Tools, PGlite, Sanity, SQLite
and USPTO now derive identifiers from the root in private modules. The
workspace wildcard exposed private paths through generated aliases even
where Node rejected them. Name the existing top-level library paths,
including index, in the source and published maps. OCCT tests resolve
kernel and shading through two package-local test aliases.

The outbox executable starts a stdio server. Its documented launch path
is still `packages/drivers/m365-mcp/src/bin-outbox.ts`. No tracked caller
imports `@beep/m365-mcp/bin-outbox`. That subpath is now closed.

## Checks

Run the package-root comparison from the driver identity evidence with
`hubspot`, `libpff`, `m365`, `m365-mcp`, `occt`, `pdf-tools`, `pglite`,
`sanity`, `sqlite` and `uspto`. At `81d11d7135a` and after migration the
236 schema identifiers and 12 string keys, including re-exports, matched.
The sorted rows produced SHA-256
`9f7856319986d67e795f7b5706d7bed34c64a1d467831f2afd7fbc06d0a09617`.

Stage each export map in a separate Node resolver fixture. Place a file at
each corresponding source or distribution path, including a hypothetical
new module. Resolve the root and all library paths from an outside caller.
Expect ERR_PACKAGE_PATH_NOT_EXPORTED for every internal module, the
outbox executable and the hypothetical module. The fixtures resolved 126
public requests and rejected 64 others. This checks resolution only.
