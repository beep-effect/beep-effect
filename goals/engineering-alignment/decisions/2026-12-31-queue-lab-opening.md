---
title: Open the queue rehearsal from the trusted CLI checkout
date: 2026-12-31
reversal: Remove the queue-lab-entry option and its comparison tests after the rehearsal.
---

The isolated queue-lab branch predates the history rewrite. Running its CLI would exercise
an older gate. Keep the current CLI checkout and let the owner name a marker with
`beep pr open --queue-lab-entry <id>`. Compare the matching remote branch against queue-lab
in beep-effect/beep-effect. Require one single-parent commit ahead, none behind, and one
new marker at `.queue-lab/entries/<id>.txt`. The only other addition must be
`.github/workflows/queue-owner-hold.yml` with the exact blob ID read from main.
The isolated base lacks that file and pull request events use the merge commit.
Keep title validation and the provenance footer.

This comparison describes the branch at opening time. Admission must independently verify
the candidate and its exact head before enqueueing. The flag grants no merge authority.

Admission with the same explicit entry checks the remote comparison on both reads.
The single commit must match the pull head and its sole parent must match the lab base.
Require the lab queue rule, the queue-lab-gate context and the full review window.
A missing queue blocks admission even if the branch would otherwise allow direct merges.
Remove the corresponding merge option with the opening option when retiring the lab.
