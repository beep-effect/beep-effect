# SCHE-07 memory-shadow census, 2026-12-21

Gate: **FAIL** on undercharges and incomplete coverage. This holds slices 13 and 15.
It does not block slice 13a with the CPU key off. No activation or retrospective
calibration is authorized by this receipt.

This is the public-safe result supplied by the orchestrator's separate retained-history
census on December 21. The slice 13a implementation lane did not collect additional
machine data or modify the census. Counts describe retained evidence, not a complete
historical census of verified scopes or kills.

The first observed sampled release was **2026-11-29T19:08:08.961Z**. The first
14-day read was **2026-12-13T19:08:08.961Z**. The retained workstation history
contained 1,409 decoded events, no duplicate rows and no opaque rows. There were
75 samples in the first interval; 12 later samples were excluded. All observed
leases were `tier:full-proof`, without individual unit granularity.

| First-interval evidence | Count |
| --- | ---: |
| Distinct admitted leases touching the window | 83 |
| Of those, admitted before the window | 2 |
| Leases with releases | 82 |
| Leases with samples | 75 |
| Released leases without samples | 7 |
| Leases without releases | 1 |
| Sampled leases with a recorded eviction | 1 |
| Paired and sampled without a recorded eviction | 74 / 83 (89.2%) |
| Sampled leases overlapping another retained pair | 10 |

An eviction reason is not evidence of a kill. Missing segments and incomplete
past scope or kill evidence cannot be counted as verified runs.

Calibration compares each sample with the estimate available when it was admitted,
learning only from releases. Two calibrated undercharges were observed: five tokens
needed against three available, then six needed against five available. Neither
undercharge belonged to the evicted sample. Ending calibration was six tokens from
a seed of three. There were 47 undercharges against charged weight. Recalibrating
past admissions with later observations would not satisfy the gate.

A separate worker journal contained 492 admission-routing rows only and established
no observation window. This evidence supports no fleet-wide acceptance claim.
