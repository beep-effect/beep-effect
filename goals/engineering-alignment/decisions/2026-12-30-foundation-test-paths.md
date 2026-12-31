---
title: Resolve foundation test imports from exact TypeScript paths
date: 2026-12-30
reversal: Restore the previous six Vitest configs together while keeping their test project paths unchanged.
---

Chalk, runtime environment, technical drawing, CLI Kit, JSON Lines and
schema tests use 46 package-local paths. Vitest string aliases also matched
a slash and suffix after each of these names. A file path replacement
could therefore redirect a different specifier before resolution.

Use the shared Vitest converter with each test project's paths and the
URL of its own config. This keeps the names anchored and the paths local.
No package export or shared alias grants access to these test imports.

Check every configured name against TypeScript and the merged Vitest
config. Append `/extra` to each name and require no alias match. Check
the shared config separately so a global fallback cannot mask a missing
local mapping.

CLI Kit's executable examples also use `@/` to import their own modules.
Resolve that prefix against CLI Kit's source directory only when the
doctest plugin is active. Ordinary tests retain only their exact names.
Run the package's `beep:doctest` script separately from the unit tests.
