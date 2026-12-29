---
title: Use oxfmt for repository formatting and oxlint for named imports
date: 2026-12-29
reversal: Revert the formatter migration and its reformat together, then run bun install.
governs:
  - packages/tooling/tool/cli/src/commands/Ci/CiLane.ts#runCiPartitionExecution
enforcedBy: []
---

We use the layout our other Effect repository uses. One root check in the first
Lint shard covers workspace and root files even when Turbo selects no packages.
Package verification still checks its own directory. Generators own the bytes of
their outputs. Oxlint orders names inside braces and leaves import groups to oxfmt.
