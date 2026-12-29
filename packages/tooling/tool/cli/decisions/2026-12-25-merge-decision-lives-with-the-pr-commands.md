---
title: The pull request commands decide merges and write a short message
date: 2026-12-25
reversal: Revert the introduction of this command.
governs:
  - src/commands/Pr/internal/MergeDecision.ts#decideMergeGate
  - src/commands/Pr/internal/MergeReservation.ts#requireMergeReservation
  - src/commands/Pr/internal/MergeText.ts#readMergeText
  - src/commands/Pr/Merge.command.ts#mergeCommand
enforcedBy:
  - test/pr-merge-decision.test.ts#names every reason, starting with the one it decides by, and no pending check as red
  - test/pr-merge.test.ts#merges the named commit with the title and the number
  - test/pr-merge.test.ts#does not merge over a red required check, named or not
  - test/pr-merge.test.ts#asks the reservation helper about the commit it merges
---

`src/commands/Pr/internal` holds the merge decision. `beep pr merge` prints all of them and has no input for a stack, a required-check override or an open window. It holds on `mergeable-unknown`, `base-not-main`, `stacked` and `reviewer-required`, reads the threads again last, and refuses an environment that shortens the window.

A stacked pull request holds. While main's rules require `beep-reviewer`, every pull request holds, because the new command does not check which app reported that check. The merge command asks the workstation's merge reservations before the merge call. For a check named `Gate` only `success` counts as green, since GitHub lets a skipped or neutral required check pass.

The squash commit gets the pull request's title with its number, and one `Co-authored-by` line for each co-author. Both texts always go into the merge call. Without a title GitHub takes the subject of a single commit instead of the pull request's title. Without a message it lists every commit message, which can break the line limits of commitlint.


Rejected: predicting the text GitHub would write. That needs the repository's settings and every commit message, and a title set by the caller makes it needless.
