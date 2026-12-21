---
title: Legal scope axes encode as plain JSON arrays
date: 2026-12-18
reversal: Drop S.toCodecJson from LegalScopeAxis and migrate stored jsonb scope columns to the tagged HashSet encoding.
governs:
  - src/values/LegalScopeContext/LegalScopeContext.model.ts#LegalScopeAxis
enforcedBy: []
---

Each legal scope axis is a `HashSet` of values wrapped in `S.toCodecJson`, so it is stored in the jsonb column as a plain JSON array.
Reason: a bare `S.HashSet` encodes to a tagged `{"_id":"HashSet"}` wrapper that the bare axis decoder rejects, so a stored scope would not round-trip.
Rejected: a bare `S.HashSet` axis, and an array axis that gives up set semantics for the overlap question.
