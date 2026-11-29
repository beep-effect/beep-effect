---
title: "Raise the heavy fleet cap to 5"
date: 2026-11-29
reversal: "Restore pool.maximumCount to 2 in BEEP_RUNNER_CONFIG on beep-fleet-prod-heavy-scale-up and restore the source cap to 2. Regenerate the repo-cli projection, then re-evaluate slice 4 under the cap-2 gate."
---

On 2026-11-29 at about 20:48 UTC, the operator answered the slice 4
capacity question: “Raise to 5 (Recommended)”. The CI goals driver recorded
the live change at 20:47:06 UTC. The driver's readback showed a Successful
update of `pool.maximumCount` from 2 to 5 in `BEEP_RUNNER_CONFIG` on the
`beep-fleet-prod-heavy-scale-up` Lambda. This PR aligns the production
configuration and the generated repo-cli projection with that cap.

Five heavy runners at up to 16 vCPU and 48 shard-overflow runners at 8 vCPU
commit at most 464 of the 512 Spot vCPU. With overflow enabled, eight is the
largest heavy count the primary quota guard accepts.

The replay used the cached certainty corpus for 2026-11-21 through 2026-11-27,
the hosted ceiling of 60, the overflow cap of 48, and the fitted 7-minute
heavy VM boot. To reproduce, run
`bun run beep ci main-replay --corpus <cached-corpus> --calibration-heavy-slots 5 --calibration-boot-minutes 7 --heavy-slots 2 --json`
and repeat with `--heavy-slots 5`. The cap-5 run also matches the new default
from the generated projection. These are modeled verdicts and job-hours.

| Policy cap | Replay scenario | Main verdicts | Offered heavy job-h/day | Started heavy job-h/day |
| --- | --- | ---: | ---: | ---: |
| 2 | Current layout | 13 / 192 | 18.22 | 16.2 |
| 2 | Throughput layout plus re-dispatch | 13 / 192 | 18.22 | 16.2 |
| 5 | Current layout | 85 / 192 | 23.38 | 23.3 |
| 5 | Throughput layout plus re-dispatch | 129 / 192 | 26.78 | 26.7 |

The cap increase alone projects 72 more verdicts. At the new cap,
re-dispatch adds another 44 (44.3% to 67.2%), with 3.41 more offered heavy
job-hours per day. The paired PR first-wave pickup p95 changes by −0.03 min
and heavy-wait p95 by +0.85 min at the fit. The four adjacent grid points
(4 slots/7 min, 6/7, 5/6, 5/8) and policy-cap checks at 6, 7 and 8 minutes
stay within the 1-minute bounds. Slice 4 passes replay admission at the
approved cap of 5. The cap-2 refusal remains the record of the prior policy.
Re-dispatch implementation and hosted scorecard verification are still pending.
