---
title: The link target check stays although nothing uses it
date: 2026-12-25
reversal: Delete sanitizeAnchorHref with its tests.
governs:
  - src/lib/url.ts#sanitizeAnchorHref
enforcedBy: []
---

Unused library code is deleted. `sanitizeAnchorHref` is an exception: it refuses unsafe link targets, it is small, and the next component with a link needs it.
