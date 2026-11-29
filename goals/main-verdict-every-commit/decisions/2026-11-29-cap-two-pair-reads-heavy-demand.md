---
title: "At the diverging cap-2 pair, heavy wait is read as unchanged heavy demand, not as a percentile delta"
date: 2026-11-29
lane: "t3/main-push-throughput-partitions"
reversal: "Delete this decision and read the cap-2 heavy-wait delta as a plain percentile if a corpus week fits at heavy 2 without an unbounded queue."
---

At heavy cap 2 the 2026-11-21..27 heavy demand exceeds supply (about 24 heavy job-hours a day plus boot against 48 slot-hours), so the queue grows for the whole window: `current-layout @ policy` reports heavy-wait p95 1575 min and 13 of 192 verdicts, and the number depends on the window length rather than on the layout. A percentile delta read there is unstable: it measures backlog age at the window end. Decision `replay-gate-reads-paired-delta` still requires the cap-2 pair, so a slice passes it when all three hold: (1) the PR first-wave pickup p95 delta is at most 1 min (the hosted pool does not diverge, so this percentile is stable); (2) the slice offers the heavy pool no more work, read as heavy slot-hours per day and heavy held hours per day no greater than the baseline arm at the same capacity, and no fewer main verdicts, so the backlog cannot grow faster; (3) the literal heavy-wait p95 delta is reported beside it and is at most 1 min. A slice that changes no heavy job (slice 3 touches only hosted Test Unit and Test Integration shards) passes (2) by construction, and the replay confirms it. Rejected: dropping the cap-2 pair (D11 makes it the admission condition), and reading it at a raised cap (money, decision `heavy-pool-stays-cap-two`).
