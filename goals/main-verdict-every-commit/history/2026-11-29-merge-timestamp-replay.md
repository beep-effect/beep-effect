# Merge-timestamp replay of 2026-11-21..27 (current layout)

The replay that SPEC slice 2 calls for, published as input for the `merge-queue-activation` owner (D28). It replays
7 UTC days of main merges and pull-request Check runs against the GitHub-hosted concurrent-job ceiling and the
heavy pool, calibrates the current layout against the measured week, and states the calibration error before any
projection. Slices 3 (throughput layout) and 4 (re-dispatch) plug in later as new
`CiMainReplayScenarioId` literals; this report has only `current-layout`.

## Commands

Captured once on 2026-11-29 (about 1,800 GitHub reads) into a cache outside the repository, then replayed from
the file as often as needed:

```sh
bun run beep ci certainty --since 2026-11-21T00:00:00Z --until 2026-11-28T00:00:00Z \
  --max-requests 2500 --preview --json --write-corpus ~/.cache/beep/main-verdict-replay/corpus-2026-11-21_28.json
bun run beep ci main-replay --corpus ~/.cache/beep/main-verdict-replay/corpus-2026-11-21_28.json
```

The capture certified (`certified: true`), so `--preview` changed nothing. A full replay run with the default
63-candidate calibration grid takes about 30 s on the workstation.

## Workload

| Field | Value |
| --- | --- |
| Window | 2026-11-21T00:00Z to 2026-11-28T00:00Z (7 days) |
| Pull-request attempts | 666 |
| Main commits | 201 (192 non-docs), 103 completed attempt-one main runs reused as job templates |
| Jobs | 46,749 |
| Peak distinct concurrent runners | hosted 60, heavy 12 |

The observed hosted peak equals the documented 60-job ceiling. The heavy peak of 12 is above cap 2: the measured
week includes heavy bursts that a constant cap of 2 does not describe, so the calibration fits an effective
heavy capacity instead of assuming one.

## Model

- Each recorded job replays its own wall time. It is released when the latest job of the same attempt that
  completed by the time it was created has completed, plus the recorded lag.
- Pools are first come, first served: hosted 60, heavy N, shard overflow 48. A heavy job holds its slot through
  the VM boot before it starts.
- The main concurrency group runs one main run and keeps one waiting. A newer push replaces the waiting run, and
  the replaced commit gets no verdict.
- Templates are main runs that reached a verdict on their first attempt. A re-run's first attempt is
  incomplete, so a re-run is never a template.
- A commit whose own first push run is a template replays its jobs. Otherwise the commit replays the nearest
  template of its docs class, falling back to any class. This covers a run that was cancelled before it
  started, a run that was re-run, and a commit with no run.
- A window that has main commits but no template is refused, rather than counting empty runs as verdicts.
- Simulated and measured hours both count jobs whose start falls inside the window.
- Jobs that ended `cancelled` without a runner never held one and occupy no pool (decision
  `replay-stop-condition-lifted`).

## Calibration (state this before using any projection)

The grid is heavy slots {3, 4, 5, 6, 7, 8, 10, 12, 14} × boot minutes {2, 4, 6, 7, 8, 10, 12}, with hosted 60 and
overflow 48. The loss is the sum of relative errors on heavy-wait p50, heavy-wait p95 and the main verdict rate.
Best fit: an effective heavy capacity of 5 with a 7-minute boot, loss 0.331.

| Run | PR first-wave pickup p95 | Heavy wait p50 | Heavy wait p95 | Main verdict rate | Heavy slot-h/day | Heavy held h/day (with boot) | Hosted job-h/day |
| --- | --- | --- | --- | --- | --- | --- | --- |
| measured (scorecard) | 1 min | 12.08 min | 50.05 min | 52.6% (101 of 192) | 24.4 | 24.4 | 275.9 |
| simulated | 2.53 min | 11.08 min | 45.55 min | 44.3% (85 of 192) | 23.3 | 56.8 | 264.9 |

Calibration error (simulated minus measured):

- first-wave pickup p95: +1.53 min
- heavy wait p50: −1 min
- heavy wait p95: −4.5 min
- main verdict rate: −8.3 pts
- heavy slot-hours per day: −1.1

How to read it:

- The replay underestimates the main verdict rate by 8 points. A projected rate is a floor within about that
  margin, not a point value.
- First-wave pickup is overstated by 1.5 minutes at p95, because the replay does not model hosted-runner
  pre-warming. That error bounds the absolute pickup projection, not a slice's delta (see "Reading a slice
  gate").
- Heavy wait is within 1 minute at p50 and 4.5 minutes at p95.
- Heavy held hours include the fitted boot. The jobs API starts a job's clock at pickup, so the measured column
  cannot show boot.

## Projections

| Run | PR first-wave pickup p95 | Heavy wait p50 | Heavy wait p95 | Main verdict rate | Heavy slot-h/day | Heavy held h/day (with boot) | Hosted job-h/day |
| --- | --- | --- | --- | --- | --- | --- | --- |
| current-layout @ calibrated (hosted 60, heavy 5, boot 7) | 2.53 min | 11.08 min | 45.55 min | 44.3% (85 of 192) | 23.3 | 56.8 | 264.9 |
| current-layout @ policy (hosted 60, heavy 2, boot 7) | 2.12 min | 718.4 min | 1575.13 min | 6.8% (13 of 192) | 16.2 | 40.4 | 212 |
| current-layout @ hosted-observed-peak (hosted 60, heavy 5, boot 7) | 2.53 min | 11.08 min | 45.55 min | 44.3% (85 of 192) | 23.3 | 56.8 | 264.9 |

What the projections say:

- At the policy cap of 2 heavy slots, this week's heavy demand does not fit. About 24 heavy job-hours a day plus
  boot need more than the 48 slot-hours a day that 2 slots supply. The queue grows without bound: heavy wait p95
  reaches 26 hours and only 13 of 192 main commits get a verdict.
- The week was served because effective heavy capacity was above 2: the calibration fits 5, and the observed
  peak is 12. Cap 2 stays the policy (decision `heavy-pool-stays-cap-two`). The gap between that cap and the
  demand it carries is an operator money question, not one the replay settles.
- The `hosted-observed-peak` row equals the calibrated row because the observed hosted peak is the documented
  60.

## Reading a slice gate

Decision `replay-gate-reads-paired-delta` sets the rule.

- The SPEC's 1-minute regression bound on PR first-wave pickup p95 and heavy-wait p95 reads the **paired
  delta**. That is the slice scenario minus `current-layout @ calibrated`, on the same corpus, with the same
  request and at the same fitted capacity.
- The calibration error above bounds absolute projections only. Both arms share its bias. The replay is
  deterministic, so a delta has no run-to-run noise:
  - it takes no random input;
  - sorts are stable, and equal-time ties go to the earlier index;
  - at one instant, completions run before releases, and releases before arrivals;
  - pools are visited in the order hosted, heavy, overflow.
  Re-running the fitted point reproduces the report byte for byte.
- A slice passes only if its delta is at most 1 minute in three places:
  - at the fitted point;
  - at each of the four grid neighbours;
  - at the policy cap, where the delta is the slice at heavy 2 minus `current-layout @ policy`. This is the
    SPEC D11 condition that a slice fits at cap 2 without regressing PR heavy-wait p95 by more than 1 minute.
- The calibrated row checks the model. The cap-2 pair is the admission condition D11 adds.

Sensitivity of the current layout across the fit's neighbours (same corpus, one-candidate grids):

| Heavy slots, boot | Loss | PR first-wave pickup p95 | Heavy wait p50 | Heavy wait p95 | Main verdict rate |
| --- | --- | --- | --- | --- | --- |
| 5, 7 (fit) | 0.331 | 2.53 min | 11.08 min | 45.55 min | 44.3% (85 of 192) |
| 4, 7 | 2.836 | 2.23 min | 24.55 min | 123.48 min | 34.9% (67 of 192) |
| 6, 7 | 0.929 | 2.37 min | 8.42 min | 23.2 min | 47.9% (92 of 192) |
| 5, 6 | 0.863 | 2.53 min | 7.7 min | 30.47 min | 46.9% (90 of 192) |
| 5, 8 | 0.766 | 2.5 min | 15.62 min | 63.83 min | 42.2% (81 of 192) |

What the table shows:

- Pickup p95 moves at most 0.3 minutes across the neighbourhood, so a pickup delta does not depend on the fit.
- Heavy wait p95 ranges from 23 to 123 minutes. A slice that changes heavy demand must clear the bound at every
  neighbour, not only at the fit.
- Reproduce each row with `bun run beep ci main-replay --corpus <corpus> --calibration-heavy-slots <h>
  --calibration-boot-minutes <b>`.

## For `merge-queue-activation`

- Any per-commit verdict scheme that adds one main or merge-group run per merge adds about 66 hosted jobs and
  one heavy Check per merge (`replayInputs`: hosted jobs per main run p50 66). On this week's numbers, the heavy
  pool is the binding constraint, not the hosted ceiling.
- Compare slice 3 and 4 scenarios as paired deltas under "Reading a slice gate". Read the calibrated row and
  its neighbours for the model, and the cap-2 pair for admission.

## Not covered

- Load outside the corpus (nightly, deploy, probe and other workflows) on the same pools.
- The hosted concurrent-job ceiling as an admin read. The documented 60 is used, and the corpus peak is the
  sensitivity row.
- Time-varying heavy capacity. Cap bursts fold into one fitted effective capacity.
- VM boot as an observed quantity. It is a fitted constant.
- Dispatch order other than first come, first served within a pool.
- Duration changes under contention. Every job replays its recorded wall time.
- Main push re-run attempts after the first.
- The `queue: max` concurrency alternative.
