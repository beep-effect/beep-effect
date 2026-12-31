---
title: Keep infrastructure composers private and preserve module paths
date: 2026-12-30
reversal: Restore the registry imports and wildcard maps, remove the two composers and regenerate aliases.
---

GitHub infrastructure and Alchemy AWS extras each derive identifiers from
their own registered slug. Retain the root, explicit index and each public
module path. New files are private until deliberately exported.

GitHub infrastructure compiles root entry points alongside its source tree.
Its publish map therefore uses `dist/src` while AWS extras uses `dist`.
Keep that distinction if restoring wildcard maps. Neither package gains
a public identity constructor.
