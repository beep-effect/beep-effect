# Throughput layout for main push runs: admission gate on 2026-11-21..27

Slice 3 (HOST-01 b). A push run of `check.yml` keeps the full profile but runs the Test Unit and Test
Integration partitions as 27 coarser legs instead of 44 partition jobs. Pull-request runs are unchanged: each
hosted partition is its own one-partition leg, whose job, artifacts and coverage layout are the partition's own.

## Layout

`ciPushLegs` (`CiPushLegs.ts`) groups the committed partition table (`CI_LANE_PARTITIONS`). An unsharded bin
stays its own leg. The Vitest shards of one package are packed by `lptAssign`, the generator the shard plans
already use, into the fewest legs whose projection stays within 960 s. The projection is a 160 s setup allowance
plus the members' measured file seconds (`weightSeconds`), and 960 s is 80% of the 20-minute `timeout-minutes`
on `test-unit-shard` and `test-integration-shard`.

| Lane | Full profile jobs | Push legs | Two-partition legs |
| --- | --- | --- | --- |
| Test Unit | 24 | 16 | repo-cli 1+6, 2+7, 3+8, 4+9; law-practice 1+5, 2+6, 3+7, 4+8 |
| Test Integration | 20 | 11 | lps-int 2+13, 3+10, 4+14, 5+8, 6+7, 9+17, 11+18, 12+19, 15+16 |

`repo-cli-5`, `unit-a` to `unit-g`, `lps-int-1` and `int-rest` stay their own legs. Each leg runs its partitions
one after another, each with its own coverage output and manifest. After each partition the leg projects that
partition's unit timings and, in a leg of two or more, moves its raw Vitest reports to
`.beep/ci-unit-reports/<leg>/<partition>/`, so the next partition can neither overwrite them nor be read in their
place. The failure upload includes that directory.

Each leg object also carries `timeoutMinutes`, 20 for each partition it runs, and both shard jobs take
`timeout-minutes: ${{ matrix.leg.timeoutMinutes }}`. A one-partition leg, so every pull-request run, keeps 20. The
admission gate below still holds every leg to the 960 s projection and the measured sum under 1200 s. The longer
timeout only stops a slow cold-cache push leg from being cancelled.

## Admission gate

| Condition | Result |
| --- | --- |
| Canonical test-id census equals the full profile | Pass. `ci-push-legs.test.ts` compares the sorted census per lane: package and file for each sharded partition from its committed plan, and package for each bin. Each test id appears once. |
| Every push leg projected inside its 20-minute shard timeout | Pass. The largest projection is 944 s (repo-cli pairs), within the 960 s budget. Each leg was also checked against the worst real same-run sum over 104 main push runs: the setup of its slowest member plus the measured test-step seconds of every member. The largest is 1073 s (`repo-cli-4+repo-cli-9`) and the next is 1007 s (`law-practice-4+law-practice-8`). Both are under 1200 s. |
| Coverage Regression gets a manifest from every push partition | Pass. Every partition writes its own sealed manifest. A leg uploads one `unit-coverage-<run>-<attempt>-<leg>` artifact holding one directory per partition, and the comparison globs `**/manifest.json` and checks each one against its expected partition (`collectCoverageProducerArtifacts`). |
| Replay paired delta ≤ 1 min at the fit, its 4 neighbours and the cap-2 pair | Pass, see below. |

## Replay

Same cached corpus as slice 2 (`corpus-2026-11-21_28.json`, about 1,800 GitHub reads, not re-captured).
`throughput-layout` merges each leg's executed shard jobs in every main run into one hosted job. The merged
duration is the members' summed wall time, less 86 s (the median per-job setup) for each absorbed member, and
never less than the longest member. Dependents are released by the merged job.

```sh
bun run beep ci main-replay --corpus ~/.cache/beep/main-verdict-replay/corpus-2026-11-21_28.json
bun run beep ci main-replay --corpus <corpus> --calibration-heavy-slots <h> --calibration-boot-minutes <b>
```

Paired deltas (throughput-layout minus current-layout, same capacity):

| Heavy slots, boot | PR first-wave pickup p95 | Heavy wait p95 | Heavy wait p50 | Main verdicts | Heavy slot-h/day | Hosted job-h/day |
| --- | --- | --- | --- | --- | --- | --- |
| 5, 7 (fit) | −0.16 min (2.53 → 2.37) | −0.02 min | 0 | 85 → 85 | 23.3 → 23.3 | 264.9 → 259.8 |
| 4, 7 | +0.14 min | 0 | +0.23 min | 67 → 67 | 22.2 → 22.2 | 252.1 → 248 |
| 6, 7 | +0.06 min | 0 | 0 | 92 → 92 | 23.8 → 23.8 | 271 → 265.3 |
| 5, 6 | −0.03 min | 0 | 0 | 90 → 90 | 23.8 → 23.8 | 269.7 → 264.1 |
| 5, 8 | 0 | +0.70 min | 0 | 81 → 81 | 23.1 → 23.1 | 261.8 → 256.9 |
| 2, 7 (policy) | 0 | 0 | 0 | 13 → 13 | 16.2 → 16.2 | 212 → 211.3 |
| 2, 6 (policy) | 0 | 0 | 0 | 14 → 14 | 16.8 → 16.8 | 213.8 → 213 |
| 2, 8 (policy) | 0 | 0 | 0 | 8 → 8 | 14.9 → 14.9 | 208.5 → 208.1 |

The worst delta is +0.70 min, for heavy-wait p95 at heavy 5 with an 8-minute boot. The cap-2 pair diverges in
both arms (heavy-wait p95 1575 min). It is read under decision `cap-two-pair-reads-heavy-demand`, which has three
conditions:

- The pickup delta is 0.
- The layout offers the heavy pool no more work. Offered heavy demand, started or still queued at window end, is
  identical, because the rewrite leaves every heavy job as it was (`ci-push-legs.test.ts`). Heavy slot-hours, held
  hours per day and the main verdicts are unchanged too.
- The literal heavy-wait delta is 0.

Projected heavy slot-hours per day: 23.3 at the fit (56.8 held hours with boot), and 16.2 at cap 2 (40.4 held).
Both are unchanged from the current layout, because the layout touches no heavy job.

## What the replay says about heavy lanes

The layout frees about 5 hosted job-hours a day and does not move the main verdict count at any capacity (85 of
192 at the fit). The heavy pool is the binding constraint, not the hosted ceiling. Whether heavy lanes should
batch on push (slice 3b, an additive `heavy.yml` layout) is reported to the goal driver, not built here. Capacity
above cap 2 stays an operator money question (decision `heavy-pool-stays-cap-two`).

## Window 6 annotation (ci-lane-economics)

Window 6 measures `check.yml` push runs from 2026-11-26T21:10Z to 2026-12-03T21:10Z, with no merge hold. If this
PR merges inside the window, its merge time is an annotated event, and the census splits there:

- **Event:** the UTC `mergedAt` of this PR, which is the `committedAt` of its squash commit on `main`.
- **Before the event:** push runs whose head is earlier on main run 24 Test Unit and 20 Test Integration
  partition jobs.
- **From the event on:** push runs at or after the squash commit run 16 and 11 legs. Such a run has at least one
  job whose name contains `+`, for example `Test Unit (repo-cli-1+repo-cli-6)`.
- **Overflow exception:** a push at or after the event whose Test Unit overflow routed any partition runs each
  hosted Test Unit partition as its own leg, so its Test Unit jobs have no `+` in their names. It still runs the
  11 Test Integration legs. Classify it by commit position, not by the `+` test, and count its Test Unit jobs as
  partition jobs.
- **Per-job minutes:** a push leg's wall time is the sum of its partitions, so per-job minutes are not comparable
  across the split. Run-level and per-partition totals are comparable.

## Revert

`git revert` of the slice commit. The push branch then publishes every partition again: the Test Plan `legs`
step, `PUSH_TEST_UNIT_LEGS` / `PUSH_TEST_INTEGRATION_LEGS`, and the `matrix.leg` shard jobs all go back. The
replay scenario literal is removed with them.
