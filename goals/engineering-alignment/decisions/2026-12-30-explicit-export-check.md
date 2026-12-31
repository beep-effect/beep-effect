---
title: Validate explicit package exports before generating workspace aliases
date: 2026-12-30
reversal: Restore wildcard alias derivation and remove the explicit export check in the same change.
---

Repo Sanity runs tsconfig-sync in check mode. Its planner already reads the
workspace manifests before any files are written. Reject wildcard entries
there for both source and published exports, including condition branches
and fallback arrays. Report the manifest and offending fields so the author
can replace each pattern with named paths.

A null target denies a subpath and may still use a pattern. Workspace
discovery globs and app-local TypeScript paths have separate meanings and
remain valid. Keep the public descriptor schema compatible while the planner
stops generating wildcard aliases.

Use the source manifest alone for test subpaths. The former test-kit registry
could restore a denied alias or replace a renamed target. Keep its exported
helper for compatibility, outside the planner. A package can expose named
paths even if it denies the root. Verify that TypeScript and Vitest agree
after removing stale entries. Reverting this part restores the registry
overlay and the requirement for a root export.

Preserve the repository's condition priority. Once a selected condition
denies access with null, stop searching that object, even when the denial
is nested. An array may still provide another alternative. Otherwise an
import denied by the package can acquire a workspace alias through default.
Reverting this rule restores the first relative path search across denials.
