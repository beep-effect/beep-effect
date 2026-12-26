---
title: sharp is forced to the catalog version
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.sharp
enforcedBy: []
---

`@xenova/transformers` wants `^0.32.0`, which carries GHSA-f88m-g3jw-g9cj,
GHSA-rgj7-g3m4-5g8c and GHSA-wq5f-xc86-pv6w.

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
