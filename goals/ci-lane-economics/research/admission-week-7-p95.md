# Window 7 admission census, December 5–12, 2026

P3 remains open. Thirteen required contexts exceeded the 20-minute wait threshold. Commitlint and Secret Scanning passed. All 15 duration p95s passed, with Test Unit closest to the limit at 19m36s. Shard pickup p95 was 17m18s against a 10-minute limit. This repository peaked at three CI-active branches against a charter load of 15–20.

## Measurement window

The checked production apply for #3742 admitted political-ontology at 2026-12-05T05:31:58Z. Its first observed heavy job started at 05:34:02Z. The seven days ended at 2026-12-12T05:31:58Z. The required-context ruleset stayed at version 54940515. Five later runner-deployment workflow runs skipped deployment. The overflow flag stayed on. The admission-label correction in #3753 and action-version updates in #3755 preserved the hosted job graph and allocation. These observations retain the December 5 anchor. [Production apply](https://github.com/beep-effect/beep-effect/actions/runs/47484067188)

Run the collector from the repository root. Use the same command with `--tsv` to export the observations.

```sh
bun run beep ci lane-timings --window --workflow check.yml --event all \
  --since 2026-12-05T05:31:58Z --until 2026-12-12T05:31:58Z --markdown
```


- required contexts: 15 (expected 15; ruleset 10240248 version 54940515 effective 2026-10-27T09:49:40.844Z)

## Successful attempt-one durations

Duration is the lane's own span (a sharded lane runs from its earliest shard start to its aggregator's completion, or to its last shard's when the aggregator was skipped on success). Wait runs from the workflow run's `created_at` to the reporting job's completion, so it also counts run queueing, `needs` chains and runner pickup. A lane breaches when either p95 is 20m00s or more.

| Required lane | n | PR | Push | p50 | p95 | Max | Wait p50 | Wait p95 | P3 state |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Check | 44 | 24 | 20 | 3m14s | 5m33s | 5m52s | 8m36s | **20m38s** | **Breach (wait)** |
| Codegen Drift | 67 | 47 | 20 | 1m32s | 1m48s | 1m53s | 6m56s | **38m08s** | **Breach (wait)** |
| Commitlint | 88 | 69 | 19 | 0m33s | 0m40s | 0m51s | 1m06s | 10m30s | Pass |
| Docgen | 42 | 22 | 20 | 3m53s | 13m48s | 14m08s | 9m14s | **29m31s** | **Breach (wait)** |
| Doctest | 50 | 30 | 20 | 3m40s | 4m49s | 5m49s | 8m02s | **26m02s** | **Breach (wait)** |
| JSDoc Ratchet | 68 | 48 | 20 | 2m42s | 3m10s | 3m22s | 6m44s | **39m45s** | **Breach (wait)** |
| Lint | 67 | 47 | 20 | 2m27s | 4m01s | 6m58s | 7m21s | **40m49s** | **Breach (wait)** |
| Nix Shell | 26 | 6 | 20 | 1m41s | 2m03s | 2m04s | 7m12s | **47m35s** | **Breach (wait)** |
| Professional Desktop IPC Stdio | 40 | 20 | 20 | 2m36s | 3m03s | 3m23s | 8m23s | **36m58s** | **Breach (wait)** |
| Repo Sanity | 67 | 47 | 20 | 5m58s | 7m56s | 8m10s | 9m33s | **43m01s** | **Breach (wait)** |
| SAST | 77 | 57 | 20 | 1m27s | 1m53s | 9m23s | 2m40s | **20m32s** | **Breach (wait)** |
| Secret Scanning | 90 | 70 | 20 | 0m31s | 0m39s | 0m42s | 1m05s | 10m49s | Pass |
| Security | 71 | 52 | 19 | 1m21s | 1m41s | 1m48s | 3m12s | **21m24s** | **Breach (wait)** |
| Test Integration | 68 | 48 | 20 | 2m51s | 10m51s | 16m19s | 7m25s | **33m20s** | **Breach (wait)** |
| Test Unit | 54 | 36 | 18 | 10m31s | 19m36s | 26m32s | 13m28s | **44m14s** | **Breach (wait)** |

## Attempt-one failures and cancellations

| Required lane | Failures | Cancellations | Invalid spans | Incomplete shard sets |
| --- | ---: | ---: | ---: | ---: |
| Check | 14 | 5 | 0 | 0 |
| Codegen Drift | 14 | 13 | 0 | 0 |
| Commitlint | 2 | 4 | 0 | 0 |
| Docgen | 14 | 7 | 0 | 0 |
| Doctest | 9 | 4 | 0 | 0 |
| JSDoc Ratchet | 10 | 16 | 0 | 0 |
| Lint | 2 | 8 | 0 | 17 |
| Nix Shell | 60 | 8 | 0 | 0 |
| Professional Desktop IPC Stdio | 45 | 9 | 0 | 0 |
| Repo Sanity | 3 | 24 | 0 | 0 |
| SAST | 9 | 8 | 0 | 0 |
| Secret Scanning | 0 | 4 | 0 | 0 |
| Security | 17 | 6 | 0 | 0 |
| Test Integration | 1 | 12 | 0 | 13 |
| Test Unit | 5 | 22 | 0 | 13 |

## Later attempts

| Required lane | Success | Failure | Cancelled |
| --- | ---: | ---: | ---: |
| Check | 0 | 0 | 0 |
| Codegen Drift | 2 | 0 | 0 |
| Commitlint | 2 | 0 | 0 |
| Docgen | 0 | 0 | 0 |
| Doctest | 0 | 0 | 0 |
| JSDoc Ratchet | 2 | 0 | 0 |
| Lint | 0 | 0 | 0 |
| Nix Shell | 0 | 0 | 0 |
| Professional Desktop IPC Stdio | 1 | 0 | 0 |
| Repo Sanity | 2 | 0 | 0 |
| SAST | 2 | 0 | 0 |
| Secret Scanning | 2 | 0 | 0 |
| Security | 2 | 0 | 0 |
| Test Integration | 0 | 0 | 0 |
| Test Unit | 0 | 0 | 1 |

Queue tripwire: Breach — shard pickup p95 17m18s > 10m00s (n=1891).

## Observed branch load

Concurrent branches count distinct branches with an in-flight beep-effect Check run. The December 5 and 12 rows cover only the parts of those UTC dates inside the window. Other repositories using the shared pool are outside this count.

| UTC date | Peak runs | Peak CI-active branches |
| --- | ---: | ---: |
| 2026-12-05 | 4 | 3 |
| 2026-12-06 | 1 | 1 |
| 2026-12-07 | 0 | 0 |
| 2026-12-08 | 1 | 1 |
| 2026-12-09 | 4 | 3 |
| 2026-12-10 | 2 | 1 |
| 2026-12-11 | 1 | 1 |
| 2026-12-12 | 0 | 0 |

## Pull requests and pushes

Each percentile uses the nearest rank within its event population. Counts are successful first attempts for each context.

| Required context | PR n | PR duration p95 | PR wait p95 | Push n | Push duration p95 | Push wait p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Check | 24 | 5m33s | 15m53s | 20 | 5m09s | 35m53s |
| Codegen Drift | 47 | 1m50s | 31m12s | 20 | 1m47s | 39m40s |
| Commitlint | 69 | 0m42s | 7m39s | 19 | 0m40s | 74m46s |
| Docgen | 22 | 14m07s | 22m08s | 20 | 12m35s | 40m21s |
| Doctest | 30 | 4m54s | 17m28s | 20 | 4m48s | 33m51s |
| JSDoc Ratchet | 48 | 3m14s | 32m30s | 20 | 3m03s | 44m41s |
| Lint | 47 | 4m01s | 35m20s | 20 | 3m32s | 45m09s |
| Nix Shell | 6 | 1m48s | 47m35s | 20 | 2m03s | 42m56s |
| Professional Desktop IPC Stdio | 20 | 1m48s | 35m06s | 20 | 3m03s | 44m15s |
| Repo Sanity | 47 | 7m54s | 36m25s | 20 | 7m56s | 47m49s |
| SAST | 57 | 1m56s | 17m36s | 20 | 1m35s | 27m22s |
| Secret Scanning | 70 | 0m39s | 6m48s | 20 | 0m39s | 20m54s |
| Security | 52 | 1m42s | 20m19s | 19 | 1m32s | 79m01s |
| Test Integration | 48 | 11m01s | 25m34s | 20 | 10m08s | 38m08s |
| Test Unit | 36 | 19m36s | 38m11s | 18 | 21m07s | 109m51s |

Shard pickup p95 by event, in seconds from job creation to runner pickup: pull_request: 17m19s (1651 observations), push: 15m28s (240 observations).

The [compressed source TSV](admission-week-7-rows.tsv.gz) contains duration, pickup and attribution rows. Uncompressed SHA-256: `172871cc0fb40563d05c1c2ba6845c317f7ed157af4d5e3abca4b7be85775ebf`.

## Decision and next measurement

The 94 runs comprised 74 pull requests and 20 pushes. Wait p95 exceeded 20 minutes on 10 contexts for pull requests and all 15 for pushes. On pushes, Test Unit also exceeded the duration threshold at 21m07s. Nix Shell had only six successful PR samples, so its PR p95 is the maximum of those six.

Keep the heavy cap at five. The next lever to investigate is shard routing when hosted pickup slows. Compare the overflow decision recorded by Test Plan with actual shard pickup, starting with PR runs 47510765712, 47508683436 and 47510276474. Together they account for 126 pickup waits over ten minutes. Continue measuring main merge pacing separately. Window 8 observes the existing configuration from 2026-12-12T05:31:58Z to 2026-12-19T05:31:58Z. Restart at the effective timestamp of any qualifying change.
