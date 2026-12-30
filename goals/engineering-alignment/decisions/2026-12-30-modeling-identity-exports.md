---
title: Preserve the JSONC nesting limit while closing modeling package wildcards
date: 2026-12-30
reversal: Restore the previous export maps and registry imports together, remove the four local composers and regenerate aliases with tsconfig-sync.
---

Gate Report, JSONC, Skill Contract and Text derive names from the identity
root in private modules. Keep each existing public module, including the
index subpath, explicit in both source and publish maps. The JSONC example
imports `MAX_NESTING_DEPTH` from `@beep/jsonc/internal/limits`. Keep that
specific path available without exposing the new composer or future
internal files. The other three packages already excluded internal files.

## Evidence

Against `59fa9027141`, import each top-level TypeScript module including
its index in each of the four packages. In package order as listed above,
sort filenames within each package and enumerate module exports. Compare
the slug, filename, export name, resolved schema identifier, string key
and literal tag, substituting a dash for absent fields. All 279 entries
matched, including 175 identifiers and 19 tags. Index re-exports count
separately. The Text occurrence preimage and its twelve elements did not
change.

For each export map, create an isolated Node consumer with placeholder
files at all source or corresponding publish paths, plus a hypothetical
future module. Resolve every module and package root. Both maps resolved
37 requests each and refused 11 each, including every private composer.
TypeScript bundler resolution against the root paths and Vitest's shared
aliases agreed on the same 48 requests. The publish test checks the map,
not the contents of a built distribution.
