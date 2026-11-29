---
title: "P1 complete: slices 1 to 3 merged, slice 4 refused by its gate"
date: 2026-11-29
kind: checkpoint
lane: "t3/main-verdict-redispatch"
reversal: "Set P1 back to in-progress and delete this checkpoint if the operator raises the heavy cap and slice 4 is re-admitted."
---

Slice 4 (HOST-01 c) was refused by its admission gate before any workflow was built (decision `slice-4-redispatch-refused-at-cap-two`, history note `2026-11-29-redispatch-admission`). The `redispatch` scenario passes the 1-minute pickup and heavy-wait bounds at the fit and its four neighbours, but at the cap-2 pair it offers the heavy pool more work. Only the replay scenario, its offered-heavy-demand and re-dispatch readings, and the evidence land. With slice 1 (#3111, guard #3140), slice 2 (#3667) and slice 3 (#3669) merged and slice 4 refused with its refusal recorded, every P1 slice is settled and P1 Implement is complete. Slice 3b was not triggered: the heavy-lane batching question was reported to the driver. The open residual is the operator money question on heavy capacity above cap 2. Next: P2 Verify (the 7- and 14-day scorecard windows), which this lane does not start.
