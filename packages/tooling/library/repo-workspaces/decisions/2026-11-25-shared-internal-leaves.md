---
title: Bounds several internal modules need live in a leaf module that imports none of them
date: 2026-11-25
reversal: Inline each bound into the module that consumes it, or import it from one consumer into the other, and delete the leaf module.
governs:
  - src/internal/limits.ts#MAX_ENUMERATION_DEPTH
enforcedBy: []
---

`limits.ts` holds the package's bound constants, so every surface imports one number without an import cycle.
Rejected: a copy per consumer, because two copies drift.
