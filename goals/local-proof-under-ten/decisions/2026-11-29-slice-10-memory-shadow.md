---
title: "Slice 10 records the SCHE-07 memory shadow"
date: 2026-11-29
kind: checkpoint
reversal: "Revert the sampler to stop recording memory samples. Retained v3 rows remain readable on older revisions."
---

The planned shadow start is 2026-11-29 on the workstation, where the existing pressure protocol is on. The first retained release with a memory sample is the observed start. If the first sample lands on 2026-11-29, the earliest read is 2026-12-13 at the same UTC time. If rollout or the first sample comes later, use the exact start and read timestamps printed by the history command. A checkout with no sampled releases has no observation window.

After 14 days, run `bun run beep quality scheduler history` on each participating host while the SCHE-09 segments are retained. Keep the corresponding `history --json` rows for the census. Compare sampled nonce and unit membership with the admitted and released records. Treat a nonce missing either its admission or release row as uncovered, including when an older writer trimmed it without archiving or an archive segment was pruned. Also count killed runs, unverified scopes, and unreadable samples as uncovered. Report counts by reason and unit alongside the verdict. The acceptance result requires evidence of coverage and zero undercharges against the estimate available at admission, including first observations and overlapping leases. File bytes are recorded separately from the anon-based charge, because capacity already accounts for reclaimable file cache.

The sampler reads cgroup v2 memory counters in a child fiber after admission and attaches the peaks to the existing release row. The report only raises its estimates and the admitted weight stays static. Slices 13 and 15 depend on slice 10 and must wait for its measured gate. Any switch-over is a separate change.
