# CI Lane Economics Plan

## Status

Status: `active`

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Cache-warm census | complete | Re-measure every required lane's p50/p95 on cache-warm PR and push waves (attempt-one successful runs only; failures and reruns feed flake attribution, never the percentiles). | Completed 2026-08-13 via the explicit 10-wave alternative; see `research/cache-warm-lane-census.md`. |
| P1 Placement decisions | complete | Decide fleet vs hosted vs free re-fit per lane from the census plus cost model. | Signed and live-falsified 2026-08-13; see `research/placement-decision.md`. No fleet additions; the one hosted re-fit candidate remains on its existing fleet placement after two runner shutdowns. |
| P2 Execute moves | complete | Move lanes per the placement table (workflow lane edits; sharding where caching cannot help). | Completed 2026-08-16: every signed zero-expansion move merged through #719. |
| P3 Evidence + close | in progress: three windows denied, window-5 preview denied, load bound restated | Prove the charter on live waves and close. | Windows 1 to 3 denied (`research/admission-week-p95.md`, `-2-`, `-3-`); window 4 previewed 2026-11-02 and never censused as a full week. The 2026-11-13 preview over `2026-11-10T04:00Z` → `2026-11-13T05:40Z` (`research/window-5-preview-2026-11-13.md`) reads `Test Unit` 24m00s p95, shard pickup 13m32s p95 and 8, 9 and 17 peak CI-active branches: shard bodies hold (slowest 9m05s), hosted runner pickup does not. Operator rulings 2026-11-13: the charter is judged at 15 to 20 CI-active branches with no governor, and the test shards stay hosted, overflowing to the self-hosted pool only past a 10-minute hosted wait (at most 48 `.2xlarge` VMs). On main: the census fix (#3229: wait from run creation to each required check, Test Integration by its shards, the window-dated 10m00s pickup limit). All of these are on main and live: aggregates that take no runner when every shard succeeded (#3258), the first-parent diff base (#3249), owner rows (#3255), and the overflow routing (#3256, #3275) with the pool applied and switched on at 2026-11-13T19:48:48Z. Window 5 runs `2026-11-13T20:00Z` → `2026-11-20T20:00Z` and is censused on or after its end; close only when every required wait p95, queue and pickup included, is below 20m00s at 15 to 20 CI-active branches. |

## Notes

- Window-5 preview and load ruling (2026-11-13): the preview census (373 Check runs, 15 contexts, ruleset
  version `54940515`) would be denied: `Test Unit` 24m00s p95 (p50 12m56s, n=112), shard pickup 13m32s p95
  (n=3,944), every other required lane under 10m18s. Peak CI-active branches were 8 (11-10), 9 (11-12) and
  17 (11-13); 11-11 had no Check runs. On main run 43370160740 every hosted job waited 10 to 16 minutes for a
  runner and the run waited 7m47s before its first job; the aggregates were created only when their shards
  finished and ran 2 to 5 seconds. Two census defects found: a lane span starts at its first shard's start, so
  the wait before it is outside every p95, and `Test Integration` is measured as its aggregate job alone. The
  operator restated the load bound; after the sizing (`research/shard-runner-sizing-2026-11-13.md`) the shards
  stay hosted and overflow to the self-hosted pool only past a 10-minute hosted wait (decision files of the day).

- Window-4 preview and repairs (2026-11-02): a preview census over the clean
  15-context span (`2026-10-27T10:00Z` → `2026-11-03T10:00Z`, 1,202 runs by
  11-02T08:00Z) read `Lint` 27m32s p95, `Test Unit` 44m27s p95 (p50 32m47s)
  and pickup 11m18s p95, with per-day peak CI-active branches of 12, 7, 4,
  28, 10 and 13 (10-28 → 11-02). Both body breaches were attributed and
  repaired the same day: Lint by #2526 (biome project scan, D5) and Test
  Unit by the re-bin plus two-wide producers (D4,
  `research/test-unit-rebin-2026-11-02.md`). Window 4 closes at
  2026-11-03T10:00Z and is censused under the old shard layout; the first
  complete week after the D4 merge is window 5 and the admission candidate.

- Population ratification (2026-11-02): ruleset `10240248` changed eight
  times after window 3 with no packet entry: `52153287` (10-06),
  `52592290` (10-09) and `53095924` (10-14) kept 16 contexts; `53211930`
  (2026-10-14T17:55:21.339Z) removed `Knip` (15); `53232671` added the
  `beep-reviewer` app check (16); `53390820` (10-15) added `Heavy / Effect
  Diagnostics` (17); `54903486` (10-27T03:20Z) removed `beep-reviewer` (16);
  `54940515`, effective 2026-10-27T09:49:40.844Z, removed `Heavy / Effect
  Diagnostics`. Version `54940515` is ratified at exactly 15 required
  contexts (verified from `gh api
  repos/beep-effect/beep-effect/rulesets/10240248/history/54940515`; the
  live ruleset lists the same 15) and is the window-4 population. The first
  complete seven-day span under it starts no earlier than
  2026-10-27T09:49:41Z, so window 4 is `2026-10-27T10:00:00Z` →
  `2026-11-03T10:00:00Z`; the half-open week need not start at midnight,
  only lie inside one population. The census gained the per-day peak
  CI-active branches column (repair decision 3, ruling 6) and splits any span
  whose GitHub listing exceeds 1000 runs, which this week does (1,202 runs by
  11-02T08:00Z against 927 in all of window 3).

- Governor status (2026-11-02): the `beep ci slots acquire` governor signed
  in `research/repair-decision-3.md` was never built; no code, hook or PR
  carries it. Window 4 is therefore censused under the load the operator's
  sessions actually put on `check.yml`, and the per-day peak column decides
  whether a breach is attributable to load above the six-branch cap. See
  `SPEC.md` Decision Log D1.

- Admission verdict (2026-10-01): window 3 (2026-09-23 → 2026-09-30) is
  denied; see `research/admission-week-3-p95.md`. 09-23/24 clear every gate;
  from 09-25 run volume rose 10–25× (58 branches in a day, 44
  `codex/effect-vitest-*` lanes over the week) and shards waited up to 59
  minutes for a free hosted runner. The repair is a queue/fan-out move, not
  a shard move, proposed that day and signed as `research/repair-decision-3.md`.

- Repair signed (2026-10-01): `research/repair-decision-3.md` (renamed from
  `-proposed`) bounds admitted load at six CI-active branches. Window-3 peak
  concurrency separates the days cleanly: passing days peaked at 2–7
  concurrent runs (4–6 branches), breaching days at 11–20 (10–18). The
  census gains a per-day peak-branches column; a week that never peaks at
  five or more is "pass, unexercised". C deferred, B reserve, D rejected.

- Population ratification (2026-10-01): ruleset `10240248` version
  `50918272`, effective 2026-09-25T14:46:59.802Z, removes `Heavy / Lint
  Policy` and is ratified at exactly 16 required contexts (verified from
  `gh api repos/beep-effect/beep-effect/rulesets/10240248/history/50918272`;
  same operator account as `49479116`; the live ruleset also lists 16). The
  change landed inside window 3, so the census resolves 16 contexts at its
  `--until` and `Lint Policy` leaves the admission table. No packet entry
  recorded the change; the census found it by failing closed (ledger
  2026-10-01). #1369 (merged the same day) now refuses any `--window` a
  ruleset change straddles, so window 3 is non-admissible on main. Its tables
  stand as attribution. The first clean 16-context week is 2026-09-26 →
  2026-10-03.

- Window-3 retarget (2026-09-24): the last repair merge is #1194 at
  2026-09-22T16:34Z, so window 3 is the first complete half-open UTC week
  after it, `2026-09-23T00:00:00Z` → `2026-09-30T00:00:00Z`; the admission
  census runs on or after 2026-09-30T00:00Z. A preview over the first 1.9
  days (`--until 2026-09-24T22:00:00Z`, exit 0, 17 contexts resolved) showed
  every required lane under 20m00s and pickup at 2m50s p95 (n=180); `Test
  Unit` 14m21s p95 (p50 11m31s) against 22m02s in window 2, `Lint Policy`
  19m51s p95 (p50 16m48s). The two `repo-cli` halves, read from the same
  runs as attempt-one successful job spans (started to completed, 25 jobs
  each, 19 cold at or above 240 s): `repo-cli-1` cold p50 676 s, max 717 s;
  `repo-cli-2` cold p50 644 s, max 696 s, both under the 756–814 s
  projection with 32 s of hash skew; `unit-a`/`unit-b` cold p50 619 s/605 s.
  A preview is not an admission: the verdict is the full-week census only,
  and the `--preview` guard that enforces that in `beep ci lane-timings`
  landed in #1219.

- Repair decision (2026-09-22): `research/repair-decision-2.md` keeps
  `Test Unit` on free hosted runners and splits the `repo-cli` shard through an
  optional `shard {index,total}` field on `CiLanePartition` (#1195, merged
  2026-09-22), with the refs-check quiet listing (#1194, merged 2026-09-22T16:34Z) as
  a companion. The shard-merge option was dropped on cold arithmetic: `unit-a`
  and `unit-b` weigh 1214 s cold each, so a merged bin is 2428 s serialized,
  about 1214 s of body at concurrency two, plus 316–374 s setup gives
  25m30s–26m28s; `lint-a` and `lint-b` weigh 1132 s and 1134 s, so merged
  they are 2266 s serialized, about 1133 s at concurrency two, giving
  24m09s–25m07s. Merging moves the breach instead of removing it. `Lint Policy` is measure-only for window 3
  (6–9 min observed on the fleet since #1180); the window-3 verdict decides
  whether `goals/time-to-certainty` C4 is pulled forward.

- Population ratification (2026-09-22): ruleset `10240248` version `49479116`,
  effective 2026-09-12T01:46:53.354Z, is ratified at exactly 17 required
  contexts (`Heavy / Coverage Regression` removed). The census command now
  carries a ratified population table keyed by history version (48600030 at
  18, 49479116 at 17) and fails closed by name on any version the packet has
  not ratified. The first complete half-open UTC week under the 17-context
  population is `2026-09-13T00:00:00Z` → `2026-09-20T00:00:00Z`.

- Admission verdict (2026-09-21): the 2026-09-04 → 2026-09-11 week is denied;
  see `research/admission-week-p95.md`. `Check` breaches by 19s, the removed
  `Coverage Regression` lane breaches at 30m58s inside its ratified window,
  and shard pickup p95 is 8m22s. The next window needs the 17-context
  population ratified with its effective date (2026-09-12T01:46:53Z) before
  the census can accept it.

- Operator ruling (2026-09-12): `Heavy / Coverage Regression` was removed
  after the admission window at 2026-09-12T01:46:53.354Z (ruleset `10240248`,
  version `49479116`), reducing the live population to 17. Version `48600030`,
  effective 2026-09-03T17:12:53.589Z, supplies the window's ratified 18 contexts.
  A windowed census resolves the latest history version strictly before its
  exclusive `--until`; recent-runs reporting retains live behavior. The
  census flags are unchanged; the expected count now comes from the ratified
  population table (2026-09-22) instead of a fixed 18.

- Prior baseline (pre-cache, hosted): Lint ~43.6m, Test Unit ~23m, Property
  Laws ~22.4m. Treat as historical only.
- ci-fleet-endgame P6 (its final close) fires when this packet delivers the
  20-minute outcome — the two packets close in that order.
- The live required set changed to 17 contexts at 2026-08-26T04:16:24Z by
  adding `Heavy / Doctest`. Its first complete current-ruleset week ends at
  2026-09-02T04:16:24Z, but the existing Test Unit breach already prevents a
  time-only close.
- The live required set changed to 18 contexts at 2026-09-03T17:12:53Z by
  adding `JSDoc Ratchet`. The 2026-09-04 through 2026-09-11 admission window
  ran entirely under that population, so its census expected exactly 18 and
  was denied on 2026-09-21 (see the admission verdict above). That 18-context
  expectation applies only to that window; the next window expects the
  17-context population effective 2026-09-12T01:46:53Z once ratified.

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug ci-lane-economics`; add a `kind: checkpoint` file there, never edit this block._

### First overflow VM launched, 2026-11-13

The overflow pool launched its first VMs at 2026-11-13T20:36:42Z, 48 minutes after `BEEP_SHARD_OVERFLOW` went on, and every job it took passed.

- Run: Check 43502623814 (pull request, head `b6e833f1c2`, created 20:33:19Z). The route job sent all 24 Test Unit shards to `Test Unit (<shard>) / Overflow`.
- Result: 24 of 24 overflow jobs concluded `success`. Each ran on its own runner named `beep-ovf-<instance id>`.
- First VM: `i-0befcf82d46671a6c`, `r7a.2xlarge`, spot, launched 20:36:42Z. Its job, `Test Unit (repo-cli-3) / Overflow`, was queued at 20:36:36Z, started at 20:37:30Z and finished at 20:42:18Z.
- Scale-up log (`/aws/lambda/beep-ovf-scale-up`): `Created instance(s): i-0befcf82d46671a6c` at 20:36:42.876Z. 31 such lines between 20:36:42Z and 20:45:16Z, and no `PassRole`, `UnauthorizedOperation` or `ERROR` line. This is the proof that the `beep-ovf` entry in `beep-ci-fleet-boundary` v5 lets the scale-up role pass the runner role.
- Pickup wait (job queued to started) over the 24 jobs: shortest 54s, median about 4m00s, longest 6m50s. The last shard finished at 20:48:44Z, 15m25s after the run was created.
- Conditions: the heavy pool was in its 2 to 8 burst (from 20:27:07Z) and #3278 had merged at 20:35:50Z with a cold cache.

Two things to watch, neither changed here because a pool change inside window 5 would restart it:

- The pool launched about one VM every 30 seconds, so the 24th shard waited 6m50s for its runner. That is inside the 10-minute tripwire but it is most of the budget.
- 32 instances launched for 24 jobs. The eight extra launched between 20:43Z and 20:45Z and no other recent Check run had overflow jobs. Cause not yet read; check on the next overflow event.

All 32 instances are terminated. The switch stays on.

Lane docs/ci-overflow-first-launch

Reverse: Delete this file and run goals decisions write; overflow itself is switched off with gh variable set BEEP_SHARD_OVERFLOW --body off

### Window 5 waits on four changes; routing alone does not reach 20 minutes at 17 branches, 2026-11-13

State after the first day under the restated bound.

- On main: the load ruling and sizing (#3222, #3230), the census fix (#3229: `Wait p50`/`Wait p95` per required context from run creation to the check reporting, Test Integration measured by its shards, the window-dated 10m00s pickup limit) and #3215 (a documentation-only pull request requests no test, lint or heavy runner).
- Measured on 2026-11-13 (83 green runs): Test Unit verdict wait p50 19m49s, p95 41m26s, made of three trips through the hosted queue: run created to the planning jobs done p95 11m00s, worst shard pickup p95 16m54s, worst shard body p95 9m21s, last shard done to the aggregate reporting p95 9m13s. On the fixed census nine of the fifteen required contexts breach on wait over the two busiest hours, where the old duration measure showed one.
- A replay of the whole job graph (it reads that day 17 to 24 percent high) puts Test Unit wait p95 on the 17-branch day at 48m22s today, 34m14s with aggregates that take no runner when every shard succeeded (#3258), 26m31s with that and the overflow as decided (#3256), and 21m15s at best inside 48 VMs with a far lower threshold. Routing alone does not reach 20 minutes on that day.
- Demand: 100 of 253 pull-request runs allocated the full 24-shard Test Unit matrix. A stale diff base explains 4 of 47 sampled (#3249, hosted-setup-tax); paths with no workspace owner explain about a tenth of those shard jobs (#3255, hosted-setup-tax); the rest edit a global input themselves.
- Open before window 5: #3258, #3249, #3255, #3256 (ships switched off; the operator applies the pool and a follow-up PR enables it). Window 5 is the first seven days after the last of them is live; its census is scheduled when that date is known. If Test Unit still breaches on measured numbers the choices are a lower overflow threshold, shorter shard bodies and planning hop, or restating the charter for the worst day.

Lane docs/check-lane-baseline-break

Reverse: Delete this checkpoint; it records measurements and open work and changes no behaviour.

### Window 5 cannot pass; the heavy-pool lanes breach on wait at two branches, so the held set merges and the window restarts, 2026-11-18

Preview census on 2026-11-18 at about 02:30Z, on main `3199097213`, with `bun run beep ci lane-timings --window --preview`.

- Whole window so far (2026-11-13T20:00Z to now): 13 of the 15 required contexts breach on wait p95, from 20m37s (SAST) to 70m49s (Docgen). Every lane's own duration p95 is under 20 minutes; the longest is Test Unit at 19m20s. Worst shard pickup p95 is 13m44s against the 10m00s tripwire (n=11,738). Peak CI-active branches: 14 on 11-13, 11 on 11-14, at most 2 on 11-15 to 11-17, 7 on 11-18. Load never reached the 15 to 20 branch charter band.
- Quiet days only (2026-11-15T00:00Z to 2026-11-18T02:00Z): pickup p95 is 1m25s and passes, and so do eleven contexts. Check (28m25s), Doctest (27m00s), Docgen (26m51s) and Test Unit (23m20s) still breach on wait at one or two branches. That is structural, not load: these lanes wait behind heavy admission and the two-runner heavy pool.
- Overflow pool `beep-ovf`: 810 scale-up calls, 858 runners requested, 847 launched, 11 retryable errors and none fatal. It launched from 2026-11-13T20:36Z to 2026-11-14T06:34Z and not since, because no hosted queue built up on the quiet days.
- Window 5 cannot pass at its census. The operator ruled on 2026-11-18 to merge the held set now and restart the window rather than run it out. The order is heavy-pool-diet lanes-first (#3302) and its slice 6, then infra turbo-cache stage 2, then infra P5, then certainty slices 13 (#3367) and 11b (#3369). Window 6 is the seven days after the last of them merges, and its census is scheduled at that time.

Lane docs/ci-window5-preview-restart

Reverse: Delete this checkpoint and keep the held set held until the window-5 census on 2026-11-20T20:10Z.

### Window 6 runs 2026-11-26T21:10Z to 2026-12-03T21:10Z, 2026-11-27

Window 6 starts after the last merge that changes a required lane. That is pin #3592 (CI binary beep-ci-3d3f90096cd3), merged at 2026-11-26T21:05:47Z. Two earlier merges also changed required lanes: #3567 (Pulumi CI fleet retirement, 17:46:50Z) and #3580 (apt .deb cache, 17:47:05Z). #3597 (fleet missed-event check trigger, 2026-11-27T00:28:52Z) changes no required context, so it does not move the anchor.

The census runs on or after 2026-12-03T21:10Z with `bun run beep ci lane-timings --window --workflow check.yml --event all --since 2026-11-26T21:10:00Z --until 2026-12-03T21:10:00Z --markdown`, with a preview around 2026-11-29.

Expected result. The heavy pool stays at cap 2 by operator ruling, with no burst. Reads on 2026-11-26 put the heavy queue-to-start p95 at 33m06s (fleet missed-event check run 45916956339), and one Lint Policy job queued for 28 minutes. Window 6 will likely breach on the heavy lanes' wait. If the only breach is heavy wait, the capacity question goes to the operator, because raising the cap is a money decision, and this goal does not change the cap.

Lane docs/ci-goals-catchup-11-27

Reverse: Delete this checkpoint and anchor window 6 at a different instant

### Window 6 preview breaches on wait, driven by heavy and main-push queueing, 2026-11-29

Preview of window 6 (2026-11-26T21:10Z to 2026-12-03T21:10Z) over 2026-11-26T21:10Z to 2026-11-29T21:16:55Z, from `bun run beep ci lane-timings --window --preview --workflow check.yml --event all` at 830d940380. All 15 required contexts were present, against ruleset 10240248.

Every required context breaches on wait p95. No duration p95 breaches: the longest is Docgen at 16m36s. The queue tripwire passes, with worst shard pickup p95 at 3m13s (n=6353). Peak CI-active branches reached 9 on 2026-11-29 and stayed at 5 or fewer on earlier days, so the window never reached the 15 to 20 branch load the pass condition names.

| Required lane | Duration p95 | Wait p95, all | Wait p95, PR | Wait p95, push |
| --- | ---: | ---: | ---: | ---: |
| Check | 5m41s | 57m09s | 43m38s | 61m52s |
| Codegen Drift | 1m44s | 29m29s | 7m28s | 50m40s |
| Commitlint | 0m38s | 26m14s | 1m29s | 48m03s |
| Docgen | 16m36s | 64m58s | 48m08s | 71m50s |
| Doctest | 4m29s | 56m37s | 42m58s | 61m31s |
| JSDoc Ratchet | 3m07s | 30m27s | 8m08s | 50m35s |
| Lint | 3m19s | 29m39s | 8m21s | 51m18s |
| Nix Shell | 2m00s | 44m25s | 7m39s | 50m58s |
| Professional Desktop IPC Stdio | 3m00s | 34m38s | 8m23s | 51m27s |
| Repo Sanity | 5m54s | 32m03s | 10m17s | 53m04s |
| SAST | 2m08s | 27m53s | 3m28s | 49m04s |
| Secret Scanning | 0m37s | 26m15s | 1m45s | 48m00s |
| Security | 1m42s | 27m59s | 3m43s | 49m08s |
| Test Integration | 8m59s | 35m26s | 11m29s | 55m23s |
| Test Unit | 12m06s | 37m35s | 15m45s | 57m40s |

The pull-request series breaches only on the three heavy lanes: Check, Docgen and Doctest. The push series breaches on every lane, including lanes that run in under a minute, because a main push run waits pending in its concurrency group behind the active main run, and the active run is bounded by the heavy lanes. Push runs are about a quarter of the samples, so they set the all-events p95.

The split at the annotated events tells the same story. The pre-event segment (to 06:23:08Z on 11-29) breaches everywhere. The Effect-bump segment (to 13:24:48Z), which had lighter load, breaches only on Check, Docgen, Doctest, Nix Shell and desktop IPC. The leg-layout segment at cap 2 (to 20:47:06Z) breaches everywhere again.

Verdict: the window cannot realistically pass. Wait samples at or over 20 minutes are already near a tenth of each light lane's series, and the census allows a twentieth. Every heavy lane breaches on its pull-request series alone.

The capacity question that the window-6 checkpoint anticipated has been answered. The operator ruled "Raise to 5" on 2026-11-29, recorded in main-verdict-every-commit, and the heavy pool cap went from 2 to 5 live at 20:47:06Z. That is window event 4, annotated and not a restart, under the window-6 ruling recorded in decisions/2026-11-29-window-6-annotate-not-restart.md, which overrides the SPEC window-restart rule for this window. Events after the preview cutoff, each at its squash commit's committedAt: event 5, pin #3684 (beep-ci-406ff56f7b76), 2026-11-29T21:36:16Z; event 6, #3690 (the cap of 5 in source), 21:42:47Z; event 7, #3687 (RoutePlan registry for change-profile, coverage and lint-policy scopes), 23:15:43Z; events 8 to 11, #3689 at 23:27:55Z, pin #3694 (beep-ci-b914202e3033) at 23:28:14Z, #3681 at 23:29:16Z and #3685 at 23:29:30Z. The census on or after 2026-12-03T21:10Z splits the series at each event and reports the cap-5 segment on its own.

Lane docs/ci-lane-economics-window-6-preview

Reverse: Delete this checkpoint; the census on 2026-12-03 is the record

### Window 6 denied on all required waits; measure main merge pacing in window 7, 2026-12-04

Window 6 denied P3. All 15 required waits breached, from Commitlint at 23m25s to Docgen at 52m38s. Every duration passed, shard pickup p95 was 4m58s across 11,056 observations, and peak load reached nine CI-active branches. The full context list and event segments are in research/admission-week-6-p95.md.

The next lever is pacing main merges against completion of the preceding main Check. Main pushes breached on all 15 contexts while PR waits breached only on Check, Docgen and Doctest. Measure the existing proof-preserving merge practice and report push and PR waits separately. Keep the heavy cap at five. Window 7 starts 2026-12-04T01:40:00Z and ends 2026-12-11T01:40:00Z, subject to the SPEC restart rule for ruleset, job-graph or runner-allocation changes. Record actual branch load at census.

Lane docs/ci-lane-economics-window-6-census

Reverse: Record a superseding checkpoint with the new lever and UTC bounds.

### Window 7 restarted when Political Ontology joined the production fleet, 2026-12-11

The production webhook update in [deploy run 47484067188](https://github.com/beep-effect/beep-effect/actions/runs/47484067188/job/145561526973) finished applying the checked plan on 2026-12-05 at 05:31:58 UTC. This changed which repositories could use the shared runners. [Political Ontology run 47482883079](https://github.com/beep-effect/political-ontology/actions/runs/47482883079) confirms heavy-fleet pickup after the apply. Window 7 runs from 2026-12-05T05:31:58Z to 2026-12-12T05:31:58Z. P3 remains open until the census. Ruleset 10240248 remained at version 54940515. PR #3753 automated an existing admission label on eligible PRs and #3755 updated action versions within existing jobs. Both retained the hosted job graph and runner assignments.

Reverse: Supersede these UTC bounds if a later qualifying change is verified.

### Window 7 denied P3 on wait, pickup and branch load, 2026-12-12

Window 7 restarted at 2026-12-05T05:31:58Z when the [production apply for #3742](https://github.com/beep-effect/beep-effect/actions/runs/47484067188) admitted political-ontology to the shared fleet. The [restart decision in #3764](https://github.com/beep-effect/beep-effect/blob/54dce13d0c22e7ca72695f0fac1edc05d77983bf/goals/ci-lane-economics/decisions/2026-12-11-window-7-shared-fleet-restart.md) supersedes the December 4 anchor and moves the cutoff to 2026-12-12T05:31:58Z.

Of 15 required contexts, 13 breached the 20-minute wait p95. All duration p95s passed in the combined sample. Shard pickup was 17m18s across 1,891 observations. Peak load was three CI-active branches against the 15–20 target. The PR and push series breached on 10 and 15 waits respectively. The full context tables and source rows are in research/admission-week-7-p95.md.

Keep the heavy cap at five. Investigate Test Plan overflow decisions against observed pickup in the runs with the most late shards, and retain the separate main-push series for merge pacing. Window 8 observes the current configuration from 2026-12-12T05:31:58Z through 2026-12-19T05:31:58Z unless a qualifying change restarts it.

Lane docs/window-seven-admission-census

Reverse: Supersede this checkpoint with a new measurement or a verified configuration change.

### Window 8 restarted when Inventory Import joined the production fleet, 2026-12-19

Window 8 runs from **2026-12-16T01:17:09Z through 2026-12-23T01:17:09Z**. P3 remains open. The December 12–19 interval spans two fleet configurations and cannot establish a seven-day verdict.

The checked production apply completed at 01:17:09 UTC on December 16. It admitted Inventory Import to the shared fleet after the earlier apply failed. The overflow group now admits both repositories and eight named workflows. An Inventory Import job started on that group at 01:37:02 UTC. The later runner deploy on push skipped. [Checked apply](https://github.com/beep-effect/beep-effect/actions/runs/49690630205/job/153063140608) · [Partner pickup](https://github.com/beep-effect/inventory-import/actions/runs/49692449318)

Ruleset 10240248 remained at version 54940515. Before the apply, #3768 updated action versions within existing jobs. Then #3770 changed the Check job graph and Test Plan overflow routing to account for shared demand. The subsequent binary pin preceded the apply. At the December 19 read, BEEP_SHARD_OVERFLOW was on, the repository had no BEEP_SHARD_OVERFLOW_USAGE variable, and all 17 usage-workflow runs had skipped. Missing partner counts keep shards hosted. [Routing change](https://github.com/beep-effect/beep-effect/pull/3770)

At the new cutoff, recheck admission and overflow activation, then report required wait and duration p95s, shard pickup, branch load and separate PR and push results. Compare Test Plan routing decisions, including hosted fallback, with slow shard pickup.

Reverse: Supersede these bounds on the next verified change to the required ruleset, job graph, allocation or overflow routing.

<!-- beep:decisions:end -->
