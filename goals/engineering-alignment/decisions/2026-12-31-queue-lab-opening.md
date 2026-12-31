---
title: Open the queue rehearsal from the trusted CLI checkout
date: 2026-12-31
reversal: Remove the queue-lab-entry option and its comparison tests after the rehearsal.
---

The isolated queue-lab branch predates the history rewrite. Running its CLI would exercise
an older gate. Keep the current CLI checkout and let the owner name a marker with
`beep pr open --queue-lab-entry <id>`. Compare the matching remote branch against queue-lab
in beep-effect/beep-effect. Require one single-parent commit ahead, none behind, and one
new file at `.queue-lab/entries/<id>.txt`. Keep title validation and the provenance footer.

This comparison describes the branch at opening time. Admission must independently verify
the candidate and its exact head before enqueueing. The flag grants no merge authority.
