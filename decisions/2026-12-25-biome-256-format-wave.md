---
title: Biome stays at 2.5.6 until its format wave lands
date: 2026-12-25
reversal: Restore the version hold only if the formatter migration is reverted.
governs:
  - syncpack.config.ts#heldDependencies
enforcedBy: []
---

Newer releases reformat `@beep/text` and `@beep/annotation` and add a
`noDeprecatedImports` error in `@beep/repo-cli`.

Ends when: the bump lands in one change with that format and lint wave, and `biome check .`
adds no other error.

The hold ended on 2026-12-29 when oxfmt replaced Biome.
