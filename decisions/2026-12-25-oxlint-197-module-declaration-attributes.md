---
title: oxlint and its plugin package stay at 1.96.0
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - syncpack.config.ts#heldDependencies.@oxlint/plugins
  - syncpack.config.ts#heldDependencies.oxlint
enforcedBy: []
---

oxlint 1.97.0 leaves `attributes` undefined on TSModuleDeclaration, `getNodeByRangeIndex`
throws, and lint jsdoc crashes on 56 files (oxc-project/oxc#30960).

Ends when: a release fixes it. Bump both together and run `bun run beep lint policy --full`;
it must show no "Error running JS plugin" row.
