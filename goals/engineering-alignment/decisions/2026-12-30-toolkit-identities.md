---
title: Preserve nested tooling imports while deriving package identities locally
date: 2026-12-30
reversal: Restore the registry imports and wildcard export maps, remove the three internal identity modules and regenerate aliases with tsconfig-sync.
---

Codegen Kit, MCPB Kit and Repo Utils now use the identity root in private
modules. Enumerate all existing non-internal TypeScript leaves recursively
in both export maps. A top-level scan would omit callers' imports of
Repo Utils schemas, errors, JSDoc helpers and TypeScript utilities. Preserve
the nested index paths as well as the package roots.

Keep `hasCertificateTable` local to the MCPB packaging steps. Its only
caller checks for an in-bounds certificate table in the unpacked executable.
That check alone cannot verify a signature. The pinned release archive
digest remains a separate check.

Against `af0154a773f`, import each non-internal source module and compare
its exports by package, path, name, schema identifier, string key and
literal tag. The 355 entries matched, including re-exports, 235 identifiers,
seven keys and 41 tags. In isolated source and publish layouts with
placeholder files, each map resolved 39 supported requests and rejected
five internal modules and three hypothetical future modules. Shared
TypeScript and Vitest aliases agreed.

The Codegen Kit suite on the base covered 18 of 24 functions. Denying
inspection of a target and creation of a temporary diff file exercises
two distinct error conversions. Check the failure tag, original cause,
target path and absence of the target after both attempts.

An isolated TypeScript consumer using the publish maps and emitted
declarations resolved all 39 public paths, all 355 recorded runtime exports
by name and three additional named import checks. It rejected the five
internal paths and all three private identity names on public leaves.
