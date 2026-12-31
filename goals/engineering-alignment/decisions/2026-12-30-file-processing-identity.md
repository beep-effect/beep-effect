---
title: Keep the file processing identity private while retaining existing entry points
date: 2026-12-30
reversal: Restore the six registry imports and wildcard maps, remove the private composer and regenerate aliases.
---

Derive schema and error identifiers from the registered file-processing slug
inside the package. Preserve all five feature paths, their index modules,
the package root and every previously addressable public source module.
The explicit source and publish maps keep new helpers private by default.

Lock the existing strings in tests using the exported schemas. This detects
a change to the package slug or a feature name even when the schemas still
encode the same values.
