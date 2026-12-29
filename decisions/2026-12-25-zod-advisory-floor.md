---
title: zod is forced to 4.6.6 for an advisory
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.zod
enforcedBy: []
---

zod below 4.6.6 carries GHSA-mrhx-c7xc-m3w5, and the tree must hold exactly one zod (#2158).

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
