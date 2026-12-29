---
title: Archive checkout journals as ordinary worktree material
date: 2026-12-29
reversal: Revert the change that removed the journal store.
governs:
  - src/commands/Worktree/Worktree.service.ts#preserveBeepMaterial
  - src/commands/Worktree/Worktree.schemas.ts#WorktreeRemovalReceipt
enforcedBy:
  - test/worktree-command.test.ts#preserves a clean lane's git-ignored .beep material and restores it as the exact inverse
  - test/worktree-command.test.ts#renders legacy attached and detached removal receipts
---

The retired publisher's run logs need no separate export. With `--archive` the material
manifest protects .beep/yeet, including torn records and dangling links, by digest.
Plain removal keeps no copy. Older receipts can carry the extra journal field.
