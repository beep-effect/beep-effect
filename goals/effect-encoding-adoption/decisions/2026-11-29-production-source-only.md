---
title: "Only production source is migrated"
date: 2026-11-29
lane: "feat/effect-encoding-adoption"
reversal: "Extend SPEC Target Surfaces to package tests under a new decision."
---

Operator ruling 2026-11-29 (round 3). Only src/ of apps and packages changes. Tests change where a migrated production API forces it. Oracle libraries and fixture builders (yaml, smol-toml, jsonc-parser, SheetJS, fflate and tar in tests) stay as dev dependencies. Rejected: production and package tests; everything tracked.
