# Main verdicts, seven days after the throughput layout

2026-11-29T13:24:48Z to 2026-12-06T13:24:48Z.

```sh
git fetch origin main:refs/remotes/origin/main &&
gh api rate_limit &&
d=~/.cache/beep/main-verdict-replay &&
bun run beep ci certainty --since 2026-11-29T13:24:48Z --until 2026-12-06T13:24:48Z \
  --json --write-corpus "$d/corpus-2026-11-29_12-06.json" &&
bun run beep ci main-replay --corpus "$d/corpus-2026-11-29_12-06.json" --heavy-slots 5 --json
```

## Hosted census

| Measure | Reading |
| --- | ---: |
| Certified capture | 818 requests, 0 partial reads, 0 refusals |
| Main merges | 80, including 5 docs-only |
| Non-docs main commits with verdicts | 62/75 (82.67%) |
| Residual to 95%, owned by `merge-queue-activation` | 12.33 percentage points (10 more verdicts for 72/75) |
| Main cancellations by actor | 13 GitHub concurrency queue, 0 explicit, 0 unattributed, 0 unread |
| No run / open / unread / late verdicts | 0 / 0 / 0 / 0 |
| PR first-wave pickup p95 | 3.65 min (201 observations) |
| Admission to heavy p95 | 15.17 min (189 observations) |
| Heavy job queue p95 | 18.35 min (551 observations) |

| Hosted jobs per run | Runs | Mean | p50 | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Main | 67 | 49 | 49 | 49 | 49 |
| PR | 201 | 52.41 | 65 | 68 | 71 |

## Recalibration

Best fit over 63 candidates: 5 heavy slots, 2-minute boot, 60 hosted slots, 48 overflow slots.
Loss 0.797 (prior week 0.331, 5 heavy slots, 7-minute boot).

| Measure | Measured | Current layout at fit | Fit error | Re-dispatch at fit | Paired delta |
| --- | ---: | ---: | ---: | ---: | ---: |
| Non-docs verdicts out of 75 | 62 | 58 | −4 | 70 | +12 |
| Verdict rate | 82.67% | 77.33% | −5.33 pp | 93.33% | +16.00 pp |
| PR first-wave pickup p95, min | 3.65 | 2.25 | −1.40 | 2.10 | −0.15 |
| Admission to heavy p50, min | 2.30 | 3.42 | +1.12 | 3.42 | 0.00 |
| Admission to heavy p95, min | 15.17 | 11.45 | −3.72 | 11.33 | −0.12 |
| Heavy slot-hours/day | 13.1 | 12.8 | −0.3 | 13.7 | +0.9 |
| Offered heavy job-hours/day | — | 12.84 | — | 13.69 | +0.85 |
| Re-dispatch attempts | — | 0 | — | 27 | +27 |

## Override losses

| Push time (UTC) | Main SHA | Cancelled Check run |
| --- | --- | ---: |
| 2026-11-29T15:02:50.000Z | `9c1076987b4e` | [46276163642](https://github.com/beep-effect/beep-effect/actions/runs/46276163642) |
| 2026-11-29T15:21:31.000Z | `87fbe13f42a3` | [46277962146](https://github.com/beep-effect/beep-effect/actions/runs/46277962146) |
| 2026-11-29T18:39:19.000Z | `9479b9d38b4a` | [46296462824](https://github.com/beep-effect/beep-effect/actions/runs/46296462824) |
| 2026-11-29T19:49:43.000Z | `406ff56f7b76` | [46303055454](https://github.com/beep-effect/beep-effect/actions/runs/46303055454) |
| 2026-11-29T23:27:59.000Z | `60016945c3ab` | [46323463183](https://github.com/beep-effect/beep-effect/actions/runs/46323463183) |
| 2026-11-29T23:28:18.000Z | `5af2f2aa010f` | [46323488994](https://github.com/beep-effect/beep-effect/actions/runs/46323488994) |
| 2026-11-29T23:29:20.000Z | `fb9c0373af0c` | [46323576790](https://github.com/beep-effect/beep-effect/actions/runs/46323576790) |
| 2026-11-30T01:06:04.000Z | `dfd4b466018e` | [46332817300](https://github.com/beep-effect/beep-effect/actions/runs/46332817300) |
| 2026-11-30T01:34:55.000Z | `86e2d67d0c37` | [46335720281](https://github.com/beep-effect/beep-effect/actions/runs/46335720281) |
| 2026-11-30T01:58:42.000Z | `c10795d399a9` | [46338027349](https://github.com/beep-effect/beep-effect/actions/runs/46338027349) |
| 2026-11-30T03:08:31.000Z | `8521940c2123` | [46345167107](https://github.com/beep-effect/beep-effect/actions/runs/46345167107) |
| 2026-11-30T03:08:42.000Z | `7ed52a0f7dd8` | [46345186241](https://github.com/beep-effect/beep-effect/actions/runs/46345186241) |
| 2026-12-03T07:25:11.000Z | `6549d8ac1112` | [47057766189](https://github.com/beep-effect/beep-effect/actions/runs/47057766189) |
