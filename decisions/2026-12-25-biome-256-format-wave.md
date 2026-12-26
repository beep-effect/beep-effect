---
title: Biome stays at 2.5.6 until its format wave lands
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@biomejs/biome
enforcedBy: []
---

Newer releases reformat `@beep/html`, `@beep/text` and `@beep/annotation` and add a
`noDeprecatedImports` error in `@beep/repo-cli`.

Ends when: the bump lands in one change with that format and lint wave, and `biome check .`
adds no other error.
