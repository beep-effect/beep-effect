---
title: next is overridden so that one copy installs
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.next
enforcedBy: []
---

The catalog's next is a canary, which does not satisfy the peer ranges `>=13` and `>=14`.
Without the override a fresh resolve adds a second, stable next.

Ends when: the catalog has a stable next, and `bun.lock` holds one next without the override.
