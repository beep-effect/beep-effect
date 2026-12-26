---
title: happy-dom is forced to 21.0.4 for an advisory
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#overrides.happy-dom
enforcedBy: []
---

happy-dom 20.x, which `@lexical/headless`, `@wyw-in-js/transform` and vitest bring, carries
GHSA-834v-8h66-3h79. The only fixed release, 21.0.4, is outside lexical's range (#2182).

Ends when: every dependent's own range resolves a release that passes
`bun run beep ci lane security` with the override removed, or the path leaves `bun.lock`.
