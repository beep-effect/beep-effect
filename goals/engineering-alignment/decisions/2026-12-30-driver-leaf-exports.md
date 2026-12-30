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

Run the same requests from a consumer outside the drivers using the root
TypeScript paths with bundler resolution and the alias expressions from
`vitest.shared.ts`. Each resolved the expected 63 source paths and rejected
32 requests. Run `bun run beep tsconfig-sync --check` to reproduce the
configuration drift check.

For the same ten packages, load every top-level library module except the
index and executable. Record the package slug, filename, export name and
`fields._tag.ast.literal` for each export with a literal tag, separated by
single spaces. Sort by byte order before comparing, since directory order
can change. All 28 rows, including 15 error tags, matched the base. Their
SHA-256 was `d84d42abdb4c3e3a2dadc477e3c8f0154cb536f722e0e6a44ab06ef0d8ff7a73`.
