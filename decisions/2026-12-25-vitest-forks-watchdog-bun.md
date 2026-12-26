---
title: vitest and its coverage packages stay at 5.1.0
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@vitest/coverage-istanbul
  - syncpack.config.ts#heldDependencies.@vitest/coverage-v8
  - syncpack.config.ts#heldDependencies.vitest
enforcedBy: []
---

vitest 5.1.1 calls `child.channel?.unref()`, which Bun lacks (oven-sh/bun#33593), so every
forks worker fails under `bunx --bun vitest`. vitest-dev/vitest#12039 fixes it on vitest main.

Ends when: `bunx --bun vitest run --pool forks` starts one test on the new release. The three
packages move together.
