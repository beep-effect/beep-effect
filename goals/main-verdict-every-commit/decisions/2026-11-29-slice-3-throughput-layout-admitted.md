---
title: "Slice 3 throughput layout admitted by its gate; heavy pool stays the binding constraint"
date: 2026-11-29
kind: checkpoint
lane: "t3/main-push-throughput-partitions"
reversal: "Revert the slice-3 commit (the push branch publishes every partition again) and delete this checkpoint."
---

Slice 3 (HOST-01 b) passed every part of its admission gate on the 2026-11-21..27 corpus (history note `2026-11-29-throughput-layout`). A push runs the full profile as 27 legs instead of 44 partition jobs, from `ciPushLegs` over the committed partition table. The census-parity test pins the canonical test-id census to the full profile. Every leg is projected at 944 s or less against the 960 s budget, and its worst real same-run sum is 1073 s against the 1200 s timeout. Every partition still writes its own coverage manifest. The `throughput-layout` replay paired delta is at most +0.70 min at the fit, at its four neighbours and at the cap-2 pair, which is read under decision `cap-two-pair-reads-heavy-demand`. Heavy slot-hours per day are unchanged: 23.3 at the fit and 16.2 at cap 2. The main verdict count is also unchanged (85 of 192 at the fit), because heavy capacity binds. Whether heavy lanes should batch on push (slice 3b) is reported to the driver and not built. Next: slice 4 (re-dispatch).
