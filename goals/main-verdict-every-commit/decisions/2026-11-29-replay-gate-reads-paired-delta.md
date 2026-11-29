---
title: "Slice gates read the paired replay delta, held across the fit's grid neighbours"
date: 2026-11-29
lane: "t3/ci-main-verdict-replay"
pullRequest: 3667
reversal: "Delete this decision and restore the 1-minute bound's reading in history/2026-11-29-merge-timestamp-replay.md if slice gates move to absolute projections."
---

The SPEC stop condition that bars a slice regressing PR first-wave pickup p95 or heavy-wait p95 by more than 1 min reads the **paired delta**: the slice scenario minus `current-layout @ calibrated`, both replayed by `beep ci main-replay` on the same corpus, with the same request and at the same fitted capacity. The calibration error (simulated minus measured) bounds the absolute projections only. It is not a noise floor on the delta: both arms share the calibration bias, and the replay is deterministic (no random input; stable sorts; equal-time ties go to the earlier index; at one instant a completion runs before a release, a release before an arrival, and pools are visited hosted, heavy, overflow), so a delta carries no run-to-run noise.

A slice passes only when the paired delta is at most 1 min at the fitted point, at each of its four grid neighbours (heavy slots ±1, boot minutes ±1), **and** at the policy cap: the slice at heavy 2 minus `current-layout @ policy`, which is the SPEC D11 condition that the slice fit at cap 2 without regressing PR heavy-wait p95 by more than 1 min. The calibrated row is the model check; the cap-2 pair is the admission condition D11 adds. On 2026-11-21..27, the fit is heavy 5 with a 7-minute boot, and across those neighbours the current-layout pickup p95 stays between 2.23 and 2.53 min while heavy-wait p95 ranges from 23.2 to 123.5 min. Pickup deltas are therefore robust to the fit, but heavy-wait deltas must be checked at every neighbour before a slice lands.
