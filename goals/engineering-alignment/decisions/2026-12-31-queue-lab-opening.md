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
Pin the reviewed workflow from #4294. It reads the hold and queue entry together on
each page. Compare the pin against the checkout in the opening tests. The older main-only
workflow would ignore the hold on queue-lab. Recheck the pin before each admission.
The isolated base lacks that file and pull request events use the merge commit.
Keep title validation and the provenance footer.

Use one pull request for the entire rehearsal. Enqueue it, apply the hold during the
slow merge group, verify withdrawal, then remove the hold and enqueue the same head
again to land. Withdrawal leaves the lab base unchanged, so both admissions verify
the same two additions. After landing, the lab already contains the workflow. The
command intentionally refuses subsequent markers because they cannot add it again.
Retire the option after recording the landing evidence.

This comparison describes the branch at opening time. Admission must independently verify
the candidate and its exact head before enqueueing. The flag grants no merge authority.

Admission with the same explicit entry checks the remote comparison on both reads.
The single commit must match the pull head and its sole parent must match the lab base.
Require the lab queue rule, the queue-lab-gate context and the full review window.
A missing queue blocks admission even if the branch would otherwise allow direct merges.
Remove the corresponding merge option with the opening option when retiring the lab.

Nightly model findings identify revisions in the main history. The isolated lab
predates that history and cannot prove ancestry for those findings. Both admission
reads validate the restricted lab comparison instead. Keep both nightly checks
for main, including the final read immediately before mutation. A failed lab
comparison stops admission and cannot fall back to merging into main.
