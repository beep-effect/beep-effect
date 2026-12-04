# Window 6 admission census, November 26 to December 3, 2026

P3 admission is denied. All 15 required contexts exceeded the 20-minute
wait p95 during the seven days from November 26 at 21:10 UTC to December 3
at 21:10 UTC. The shortest wait p95 was Commitlint at 23m25s and the
longest was Docgen at 52m38s. Every duration p95 was below 20 minutes.
Peak load was nine CI-active branches, below the 15–20 branch target.

Main pushes breached on every context. Pull requests breached on Check,
Docgen and Doctest. After the heavy cap rose to five, 13 contexts still
breached on wait. The segment tables below distinguish these populations.

The collector ran at a1b8aef4dc4 with both UTC bounds, workflow
`check.yml`, event `all`, and `--window --markdown`. During a GitHub API
incident, the collection used cached successful reads and smaller pages
on transient failures. The full census passed the collector's completeness
checks. The segment tables use its successful attempt-one TSV observations.

- required contexts: 15 (expected 15; ruleset 10240248 version 54940515 effective 2026-10-27T09:49:40.844Z)

### Reproduce the measurements

The [compressed source TSV](admission-week-6-rows.tsv.gz) contains every derived row.
Verify the uncompressed SHA-256 with `gzip -dc admission-week-6-rows.tsv.gz | sha256sum`:
`053bf32866058c69641151bd453fc96db72b0bad8a10ca63bbeb680ca9834cb9`.

To collect fresh rows at the recorded commit, run:

```sh
bun run beep ci lane-timings --window --workflow check.yml --event all \
  --since 2026-11-26T21:10:00Z --until 2026-12-03T21:10:00Z --tsv
```

During recovery, each successful JSON response was cached under the SHA-256
of the exact endpoint string. On a cache miss the client issued the normal
request. After both 100-job and 30-job pagination exhausted retries for an
attempt, the collector restarted that attempt at page 1 with five jobs per
page, then one if needed. All other pagination, deduplication and refusal
rules stayed in effect. Both outputs came from the same completed report.

To recompute an interval, filter `population=duration` by `runCreatedAt`
in the half-open UTC bounds, then group by lane. For each metric, sort the
nonempty seconds and take the value at one-based rank `ceil(0.95 × n)`.
For the event columns filter by `event`; for the cap-five column start
at November 29 20:47:06 UTC and end at the window cutoff.

## Successful attempt-one durations

Duration is the lane's own span (a sharded lane runs from its earliest shard start to its aggregator's completion, or to its last shard's when the aggregator was skipped on success). Wait runs from the workflow run's `created_at` to the reporting job's completion, so it also counts run queueing, `needs` chains and runner pickup. A lane breaches when either p95 is 20m00s or more.

| Required lane | n | PR | Push | p50 | p95 | Max | Wait p50 | Wait p95 | P3 state |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Check | 209 | 118 | 91 | 3m22s | 5m48s | 6m22s | 12m37s | **48m55s** | **Breach (wait)** |
| Codegen Drift | 334 | 243 | 91 | 1m30s | 1m46s | 4m06s | 3m38s | **28m45s** | **Breach (wait)** |
| Commitlint | 389 | 299 | 90 | 0m33s | 0m40s | 0m50s | 0m40s | **23m25s** | **Breach (wait)** |
| Docgen | 200 | 109 | 91 | 5m32s | 15m40s | 17m37s | 17m39s | **52m38s** | **Breach (wait)** |
| Doctest | 211 | 120 | 91 | 3m28s | 5m02s | 5m16s | 13m59s | **46m19s** | **Breach (wait)** |
| JSDoc Ratchet | 357 | 266 | 91 | 2m43s | 3m10s | 8m04s | 4m49s | **29m48s** | **Breach (wait)** |
| Lint | 364 | 273 | 91 | 2m25s | 3m43s | 18m24s | 4m44s | **29m31s** | **Breach (wait)** |
| Nix Shell | 111 | 20 | 91 | 1m40s | 2m03s | 2m11s | 5m30s | **40m19s** | **Breach (wait)** |
| Professional Desktop IPC Stdio | 236 | 145 | 91 | 1m48s | 3m00s | 6m56s | 4m25s | **32m37s** | **Breach (wait)** |
| Repo Sanity | 361 | 271 | 90 | 5m16s | 8m08s | 8m23s | 7m44s | **31m53s** | **Breach (wait)** |
| SAST | 364 | 273 | 91 | 1m32s | 2m07s | 4m28s | 2m08s | **25m02s** | **Breach (wait)** |
| Secret Scanning | 390 | 299 | 91 | 0m31s | 0m39s | 1m01s | 0m39s | **23m30s** | **Breach (wait)** |
| Security | 333 | 243 | 90 | 1m20s | 1m42s | 5m27s | 1m52s | **27m08s** | **Breach (wait)** |
| Test Integration | 349 | 258 | 91 | 6m27s | 10m21s | 13m55s | 7m45s | **32m49s** | **Breach (wait)** |
| Test Unit | 309 | 218 | 91 | 9m53s | 13m37s | 18m13s | 11m46s | **36m19s** | **Breach (wait)** |

## Attempt-one failures and cancellations

| Required lane | Failures | Cancellations | Invalid spans | Incomplete shard sets |
| --- | ---: | ---: | ---: | ---: |
| Check | 23 | 23 | 0 | 0 |
| Codegen Drift | 48 | 8 | 0 | 0 |
| Commitlint | 1 | 0 | 0 | 0 |
| Docgen | 24 | 31 | 0 | 0 |
| Doctest | 17 | 27 | 0 | 0 |
| JSDoc Ratchet | 21 | 12 | 0 | 0 |
| Lint | 0 | 8 | 0 | 62 |
| Nix Shell | 275 | 4 | 0 | 0 |
| Professional Desktop IPC Stdio | 145 | 9 | 0 | 0 |
| Repo Sanity | 8 | 21 | 0 | 0 |
| SAST | 23 | 3 | 0 | 0 |
| Secret Scanning | 0 | 0 | 0 | 0 |
| Security | 54 | 3 | 0 | 0 |
| Test Integration | 3 | 20 | 0 | 62 |
| Test Unit | 17 | 42 | 0 | 66 |

## Later attempts

| Required lane | Success | Failure | Cancelled |
| --- | ---: | ---: | ---: |
| Check | 1 | 0 | 0 |
| Codegen Drift | 6 | 1 | 0 |
| Commitlint | 8 | 0 | 0 |
| Docgen | 1 | 0 | 0 |
| Doctest | 1 | 0 | 0 |
| JSDoc Ratchet | 5 | 3 | 0 |
| Lint | 0 | 0 | 0 |
| Nix Shell | 1 | 0 | 0 |
| Professional Desktop IPC Stdio | 5 | 0 | 0 |
| Repo Sanity | 6 | 2 | 0 |
| SAST | 7 | 1 | 0 |
| Secret Scanning | 8 | 0 | 0 |
| Security | 6 | 1 | 0 |
| Test Integration | 0 | 0 | 0 |
| Test Unit | 0 | 5 | 0 |

Queue tripwire: Pass — shard pickup p95 4m58s ≤ 10m00s (n=11056).

## Per-day peak CI-active branches

The charter measures admission at 15–20 CI-active branches. A run is in flight from its start to its last update; a branch is CI-active while it has a run in flight.

| UTC day | Peak concurrent runs | Peak concurrent branches |
| --- | ---: | ---: |
| 2026-11-26 | 6 | 4 |
| 2026-11-27 | 6 | 5 |
| 2026-11-28 | 1 | 1 |
| 2026-11-29 | 9 | 9 |
| 2026-11-30 | 9 | 7 |
| 2026-12-01 | 4 | 3 |
| 2026-12-03 | 4 | 2 |

## Changes during the week

Each interval starts at the listed UTC time and ends at the next boundary. A sample belongs to the interval in which its workflow run was created. Percentiles use the same nearest-rank rule as the full census. A dash marks an empty sample.

| Interval | UTC start | Change | Successful lane observations |
| --- | --- | --- | ---: |
| 1 | 11-26 21:10:00 | Window opens | 717 |
| 2 | 11-27 09:21:31 | #3632 | 877 |
| 3 | 11-29 06:23:07 | #3662 | 37 |
| 4 | 11-29 07:29:32 | #3663 | 329 |
| 5 | 11-29 13:24:48 | #3669 | 512 |
| 6 | 11-29 20:47:06 | Live heavy cap rises to 5 | 39 |
| 7 | 11-29 21:36:16 | #3684 | 54 |
| 8 | 11-29 21:42:47 | #3690 | 163 |
| 9 | 11-29 23:15:43 | #3687 | 42 |
| 10 | 11-29 23:27:55 | #3689 | 0 |
| 11 | 11-29 23:28:14 | #3694 | 0 |
| 12 | 11-29 23:29:16 | #3681 | 0 |
| 13 | 11-29 23:29:30 | #3685 | 367 |
| 14 | 11-30 02:46:03 | #3705 | 910 |
| 15 | 12-03 04:52:14 | #3719 | 68 |
| 16 | 12-03 06:53:31 | #3727 | 29 |
| 17 | 12-03 07:24:51 | #3728 | 176 |
| 18 | 12-03 12:47:02 | #3729 | 27 |
| 19 | 12-03 13:15:48 | #3731 | 131 |
| 20 | 12-03 17:10:51 | #3732 | 39 |

Each cell gives duration p95 / wait p95.

| Required context | 1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Check | 5m13s / 87m01s | 6m05s / 57m09s | 4m57s / 26m31s | 3m22s / 29m59s | 5m29s / 52m47s |
| Codegen Drift | 1m39s / 33m20s | 1m43s / 29m29s | 1m37s / 5m06s | 1m49s / 5m40s | 1m44s / 25m23s |
| Commitlint | 0m36s / 29m52s | 0m41s / 27m02s | 0m39s / 2m11s | 0m36s / 1m13s | 0m37s / 22m29s |
| Docgen | 16m32s / 93m28s | 16m59s / 67m21s | 16m02s / 24m30s | 15m23s / 32m38s | 16m20s / 64m58s |
| Doctest | 4m17s / 93m10s | 4m28s / 58m53s | 4m45s / 23m16s | 4m49s / 25m24s | 4m33s / 45m20s |
| JSDoc Ratchet | 3m07s / 33m04s | 3m07s / 30m56s | 2m38s / 6m31s | 3m22s / 6m33s | 3m00s / 27m00s |
| Lint | 3m01s / 32m21s | 3m32s / 30m49s | 2m58s / 6m41s | 2m58s / 6m24s | 3m19s / 27m34s |
| Nix Shell | 2m00s / 74m07s | 1m57s / 44m25s | 1m38s / 5m16s | 2m03s / 23m48s | 1m55s / 35m27s |
| Professional Desktop IPC Stdio | 2m49s / 57m52s | 3m00s / 41m25s | 2m20s / 5m28s | 3m31s / 24m43s | 2m50s / 29m41s |
| Repo Sanity | 4m56s / 34m27s | 5m35s / 32m24s | 5m02s / 10m17s | 5m26s / 9m08s | 8m18s / 31m29s |
| SAST | 1m48s / 30m43s | 2m22s / 27m59s | 1m35s / 3m48s | 1m52s / 2m38s | 2m01s / 23m11s |
| Secret Scanning | 0m35s / 29m45s | 0m38s / 26m56s | 0m39s / 0m51s | 0m35s / 1m10s | 0m38s / 22m28s |
| Security | 1m58s / 32m13s | 1m52s / 38m49s | 1m08s / 3m33s | 1m38s / 3m02s | 1m36s / 23m20s |
| Test Integration | 9m12s / 36m48s | 8m59s / 35m55s | 7m01s / 7m43s | 8m39s / 10m14s | 9m26s / 29m11s |
| Test Unit | 12m06s / 39m43s | 11m41s / 37m35s | 10m32s / 13m45s | 11m08s / 15m54s | 14m20s / 35m52s |

Each cell gives duration p95 / wait p95.

| Required context | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Check | 3m19s / 13m26s | 3m31s / 15m49s | 5m28s / 35m45s | 3m23s / 17m28s | — |
| Codegen Drift | 1m37s / 8m16s | 1m31s / 10m12s | 1m43s / 27m34s | 1m36s / 16m36s | — |
| Commitlint | 0m31s / 3m24s | 0m34s / 0m37s | 0m40s / 21m13s | 0m35s / 0m38s | — |
| Docgen | 4m04s / 12m06s | 12m21s / 14m40s | 13m36s / 35m58s | 3m58s / 20m09s | — |
| Doctest | 3m34s / 12m28s | 4m35s / 14m32s | 5m04s / 38m43s | 3m46s / 21m44s | — |
| JSDoc Ratchet | 2m41s / 8m56s | 2m56s / 11m37s | 3m26s / 29m16s | 2m54s / 18m12s | — |
| Lint | 2m45s / 11m08s | 8m09s / 14m26s | 3m52s / 29m52s | 3m05s / 18m26s | — |
| Nix Shell | 1m42s / 7m39s | 1m33s / 10m19s | 2m03s / 28m20s | 1m42s / 16m57s | — |
| Professional Desktop IPC Stdio | 3m00s / 8m42s | 2m30s / 10m32s | 2m56s / 28m50s | 2m50s / 17m49s | — |
| Repo Sanity | 8m13s / 14m21s | 8m13s / 13m59s | 8m14s / 33m51s | 8m14s / 20m51s | — |
| SAST | 1m29s / 4m22s | 1m54s / 2m09s | 2m15s / 23m14s | 1m54s / 13m54s | — |
| Secret Scanning | 0m30s / 3m24s | 0m34s / 0m38s | 0m36s / 22m03s | 0m31s / 12m38s | — |
| Security | 1m22s / 4m09s | 1m15s / 1m36s | 1m34s / 22m53s | 1m20s / 13m32s | — |
| Test Integration | 6m47s / 10m19s | 9m36s / 11m17s | 13m30s / 32m01s | 8m00s / 20m36s | — |
| Test Unit | 13m32s / 15m06s | 14m53s / 16m34s | 18m13s / 34m46s | 11m48s / 22m43s | — |

Each cell gives duration p95 / wait p95.

| Required context | 11 | 12 | 13 | 14 | 15 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Check | — | — | 6m01s / 49m38s | 5m33s / 31m41s | 5m41s / 8m07s |
| Codegen Drift | — | — | 1m47s / 21m33s | 1m45s / 28m09s | 2m04s / 4m35s |
| Commitlint | — | — | 0m36s / 18m52s | 0m41s / 21m10s | 0m41s / 1m22s |
| Docgen | — | — | 15m06s / 45m34s | 13m43s / 37m25s | 12m22s / 15m14s |
| Doctest | — | — | 5m06s / 46m00s | 5m12s / 35m54s | 4m43s / 11m32s |
| JSDoc Ratchet | — | — | 3m13s / 22m39s | 3m04s / 30m18s | 3m53s / 6m25s |
| Lint | — | — | 3m50s / 22m38s | 3m50s / 29m55s | 3m51s / 6m04s |
| Nix Shell | — | — | 2m00s / 40m19s | 1m56s / 30m36s | 2m06s / 3m47s |
| Professional Desktop IPC Stdio | — | — | 2m44s / 22m56s | 2m57s / 33m39s | 2m58s / 4m40s |
| Repo Sanity | — | — | 8m16s / 27m56s | 8m11s / 34m50s | 6m59s / 8m53s |
| SAST | — | — | 1m45s / 19m43s | 1m56s / 22m31s | 1m54s / 2m28s |
| Secret Scanning | — | — | 0m37s / 18m48s | 0m38s / 21m15s | 0m57s / 1m29s |
| Security | — | — | 1m35s / 20m02s | 1m34s / 22m38s | 1m40s / 2m27s |
| Test Integration | — | — | 11m42s / 27m16s | 10m42s / 31m55s | 8m55s / 10m40s |
| Test Unit | — | — | 14m28s / 29m46s | 14m06s / 35m56s | 11m03s / 13m34s |

Each cell gives duration p95 / wait p95.

| Required context | 16 | 17 | 18 | 19 | 20 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Check | 5m24s / 10m05s | 5m49s / 31m19s | 4m52s / 7m35s | 6m22s / 11m43s | 5m29s / 9m17s |
| Codegen Drift | 1m53s / 4m17s | 2m15s / 28m51s | 1m42s / 5m32s | 1m49s / 4m13s | 1m44s / 12m09s |
| Commitlint | 0m37s / 0m41s | 0m43s / 26m10s | 0m33s / 0m36s | 0m50s / 1m22s | 0m45s / 5m44s |
| Docgen | 13m51s / 17m23s | 12m55s / 31m00s | 12m24s / 16m05s | 4m50s / 9m52s | 4m39s / 12m45s |
| Doctest | 4m42s / 9m06s | 5m16s / 31m12s | 5m03s / 8m34s | 5m03s / 14m50s | 5m01s / 11m31s |
| JSDoc Ratchet | 2m39s / 4m27s | 5m18s / 28m59s | 8m04s / 9m55s | 3m10s / 7m30s | 2m58s / 14m02s |
| Lint | 3m29s / 5m19s | 18m24s / 29m42s | 3m38s / 5m27s | 4m00s / 6m35s | 3m35s / 13m26s |
| Nix Shell | 1m39s / 3m13s | 2m11s / 29m14s | 2m03s / 3m49s | 1m50s / 3m10s | 1m44s / 4m47s |
| Professional Desktop IPC Stdio | 2m55s / 4m29s | 3m05s / 30m20s | 2m42s / 4m29s | 2m43s / 4m18s | 3m20s / 12m03s |
| Repo Sanity | 8m14s / 10m04s | 8m16s / 34m11s | 6m00s / 7m51s | 8m02s / 10m15s | 7m54s / 17m31s |
| SAST | 1m22s / 1m39s | 2m30s / 26m57s | 1m34s / 1m58s | 2m10s / 2m57s | 1m54s / 7m23s |
| Secret Scanning | 1m01s / 1m05s | 0m43s / 26m05s | 0m34s / 0m37s | 0m46s / 1m12s | 0m46s / 5m35s |
| Security | 3m02s / 3m20s | 1m52s / 27m08s | 1m20s / 1m45s | 1m32s / 2m16s | 1m36s / 6m47s |
| Test Integration | 9m19s / 11m02s | 13m55s / 34m58s | 8m24s / 9m13s | 11m43s / 14m18s | 9m27s / 14m54s |
| Test Unit | 11m55s / 13m45s | 13m36s / 36m41s | 11m37s / 13m28s | 14m56s / 17m01s | 11m27s / 17m19s |

Each cell gives duration p95 / wait p95.

| Required context | Cap 5 | PR | Push |
| --- | ---: | ---: | ---: |
| Check | 5m57s / 31m19s | 6m05s / 34m15s | 5m17s / 59m47s |
| Codegen Drift | 1m47s / 27m23s | 1m47s / 10m07s | 1m45s / 40m36s |
| Commitlint | 0m41s / 19m50s | 0m40s / 2m29s | 0m41s / 37m40s |
| Docgen | 13m45s / 35m39s | 15m23s / 38m16s | 16m02s / 64m58s |
| Doctest | 5m04s / 34m13s | 5m03s / 37m05s | 4m45s / 58m53s |
| JSDoc Ratchet | 3m10s / 25m00s | 3m11s / 11m38s | 3m04s / 41m44s |
| Lint | 3m52s / 26m31s | 3m51s / 11m55s | 3m35s / 41m50s |
| Nix Shell | 2m03s / 30m36s | 1m55s / 7m48s | 2m03s / 40m41s |
| Professional Desktop IPC Stdio | 3m00s / 29m20s | 2m36s / 12m15s | 3m05s / 41m30s |
| Repo Sanity | 8m14s / 31m53s | 8m09s / 14m21s | 8m05s / 44m55s |
| SAST | 2m07s / 20m55s | 2m13s / 4m47s | 1m34s / 38m33s |
| Secret Scanning | 0m40s / 19m45s | 0m38s / 2m37s | 0m39s / 37m31s |
| Security | 1m40s / 21m05s | 1m45s / 5m00s | 1m31s / 38m49s |
| Test Integration | 11m42s / 31m44s | 10m34s / 15m08s | 9m35s / 45m31s |
| Test Unit | 14m53s / 34m46s | 13m48s / 18m05s | 12m41s / 46m46s |
