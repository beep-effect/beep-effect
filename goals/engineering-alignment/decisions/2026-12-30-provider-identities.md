---
title: Derive cost controls and Vercel identifiers inside each package
date: 2026-12-30
reversal: Restore registry imports and wildcard maps, remove the private composers and regenerate aliases.
---

Both packages use their registered slugs to preserve schema identifiers
without loading the full registry. Keep the root, index and existing public
modules explicit so that adding a provider helper cannot expose it.

Cost controls compiles stack entry points alongside its source directory.
Keep its publish targets under `dist/src` even if restoring wildcard maps.
Vercel compiles the source directory alone and keeps targets under `dist`.
