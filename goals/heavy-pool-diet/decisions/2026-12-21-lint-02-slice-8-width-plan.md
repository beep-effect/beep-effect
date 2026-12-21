---
title: "LINT-02 slice 8 rechecked on current main; hosted gate remains open"
date: 2026-12-21
kind: checkpoint
reversal: "Revert this slice commit to restore fixed state width one and remove the checkpoint."
---

Rechecked origin/main 429877dbf49b on 2026-12-21. #3041 and #3135 are ancestors; P0 remains complete in the manifest. The November 27 checkpoint supersedes stale slice-6 prose. #3732 derives total local widths but retains the fixed state width and does not supersede slice 8. The checkout has no unacknowledged P0/P1 rows or competing registered sessions. Derive state from slots remaining after two medium slots, cap it at two, and return spare slots to medium. For budgets below three, serialize medium/state/doctor. Budget one cannot satisfy medium >=2 and is explicitly excluded from that claim. Full scope and doctor argv stay unchanged. policyLint is the existing Turbo-slot budget; doctor is outside that count. Task sets, unfiltered state selection, proof base and exit handling are preserved. No qualified candidate hosted observations exist; retain draft status until >=10 runs per arm show p50/p95 each >=90 s better and memory.peak <24 GB. No savings are claimed. See history/lint-width.md for reproduction and handoff.
