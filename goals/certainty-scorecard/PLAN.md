# Certainty Scorecard Plan

## Status

Status: `active`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Re-read the live job names, lane contexts and journal shapes the levers touch; confirm the lever status table. | `SPEC.md` lever table matches the checkout at the start commit; any drift is a decision file. |
| P1 Implement | in-progress | Land the slices below in order: the CLI and mapping first, the nightly next, the local economics after. | Every slice merged with its admission gate green. |
| P2 Verify | pending | Run the nightly for 7 consecutive nights on main and the fleet economics census across a lane retirement. | 7 certified reports with no api-partial certification; retire fixture and fleet census recorded under `history/`. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Slices

PR-sized, in landing order. At most three open at once; the first three can open together as soon as the
graduation merges. Lever gates are in `SPEC.md` (Levers).

| # | PR | Levers | Size | Admission gate | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | feat(ci): beep ci certainty head-level required-green and main-verdict report | MEAS-01 slice 1, MEAS-04 | M | Committed fixture corpus replays exactly; fixtures for the admission-to-Heavy start p50 and the full-to-owner-scoped Test Unit conversion share rows; monotonicity fixture; api-partial census refuses certification; per-attempt reads avoid the run 42646019844 502s; CLI only | none |
| 2 | fix(ci): map partition jobs to lanes with a conservation test | ROUT-05 slice 1 | S | Post-#3043/#3046 fixture maps every job (20 Test Integration partitions, 24 Test Unit jobs, Test Integration, Test Unit, Property Laws partitions, Test Plan, conditional aggregate names); old receipt reproduces 242 skipped, 0 skippedReds | none |
| 3 | fix(yeet): attribute refusals by failure kind | MEAS-02 (with DEPS-10) | S | `actionableLaneMix` total equals `redAttempts`; `gate-order-handoff.test.ts` green | none; must merge before any WaveOrder re-seed in `local-proof-under-ten` |
| 4 | ci: certainty-nightly workflow | MEAS-01 slice 2 | S | Workflow-security enumeration test; first run's runner-minutes and request count recorded; cache-policy baseline re-recorded; merge identity planned (App token cannot merge workflow PRs) | 1 |
| 5 | feat(repo-cli): archive trimmed admission rows | SCHE-09 | S | Archive fold tests; mixed-revision rows decode | none; `local-proof-under-ten` reads it before its scheduler levers |
| 5b | feat(repo-cli): stamp capacity and host pressure on admitted and released rows | SCHE-09 slice 2 | S | Old rows decode and older readers keep the new optional fields byte-for-byte; promotion p95 overhead measured before and after; where the facts live (journal rows or unit observations) recorded as a decision | 5 |
| 6 | feat(yeet): journal final-check attempts | MEAS-07 | S | Journaling unit test plus a ready-gate regression fixture | none |
| 7 | fix(worktree): export attempt journals to local state on retire | PERIL-11 slice 1 | M | Retire, copy-failure, restore, duplicate-import, residue-reap maxAgeDays=0 fixture; each (runId, attemptId) once | 6 |
| 8 | chore(fleet): T3 root in roots.json; split monitor time out of economics | PERIL-11 slice 2 | S | `yeet economics --fleet` counts the T3 lane; runbook list updated | 7 |
| 9 | feat(yeet): optional host and seat fields on started rows; read fleet hosts read-only | PERIL-11 slice 3 | M | Old rows decode; fleet read uses only existing SSH routes and writes nothing remote; no raw rows leave local state | 7 |
| 10 | fix(yeet): report terminations apart from reds | MEAS-03 | S | Adjudicated fixtures; denominator change recorded | 3, 6 |
| 10b | fix(yeet): type the handler errors still read as unlocated | MEAS-03 slice 2 (unscheduled) | S | Adjudicated fixtures for the residual classes (publish input refusals, GitHub transport and rate limits, review-thread readiness refusals) drawn from a stratified sample of the live `unlocated` rows; `actionableLaneMix` total equals `redAttempts`; an unknown bucket stays | 10 |
| 11 | feat(ci): optional step and per-task outcome fields under v1 | ROUT-05 slice 2 | M | v1 corpora still decode; aggregator and setup reds become unknown | 2 |
| 11b | feat(ci): emit per-task outcome records the route capture reads into `tasks` | ROUT-05 slice 2b (the ROUT-06 producer) | S | Each lane step writes one `{task, outcome}` record per Turbo task from its run summary, uploaded with the run, and the capture fills `HostedJob.tasks` from it with its extra reads counted against the REST budget; a `check.yml` change, so the operator hand-merges it (the App token cannot merge a workflow PR) and the cache-policy baseline is re-recorded in the same PR; emitted rows decode under `route-corpus/v1`; a seeded failing task is classified `task` and a seeded setup failure `setup` | 11 |
| 12 | chore(route): capture 2026-10-31..now | ROUT-05 slice 3 | S | Captured by date range as a bounded background reader under github-budget-ledger's reserve signal (by hand and checkpointed until the signal lands); census conservation holds | 11 |
| 13 | feat(ci): project unit-results.json timings | MEAS-06 | S | Adds its own every-event upload (today's is failure-only); rows for every executed package; file counts equal expectedTestFiles by event; `check.yml` only, no `heavy.yml` edit; cache-policy baseline re-recorded in the same PR; merge identity planned (App token cannot merge workflow PRs) | 1 |
| 14 | refactor(ci): consolidate the lane-id maps | MEAS-05 slice 1 | S | One map; existing census and corpus tests unchanged | 2 |
| 15 | feat(quality): ledger fold with absent-source rows | MEAS-05 slice 2 | M | At least 95% of job-minutes mapped on three reference runs; no umbrella double count; the empty-leg runner-minutes row computed per run, with a fixture for a run that allocated an empty partition | 14, 1 |
| 16 | feat(yeet): join PSI samples | MEAS-08 | S | None (pure join, no hot-path stamps) | 15 |
| 18 | feat(ci): report the sibling-goal rows and re-read main over a 7-day horizon | SPEC "Numbers the scorecard reports" (driver ruling 2026-11-27) | M | Heavy slot-minutes, heavy-queue p95, heavy-wait p95, Lint Policy wall p95, Property Laws p95, PR first-wave pickup p95, main cancel actor, replay inputs and the 7-day main horizon in `beep ci certainty` and its summary, aggregates only; `ci-certainty.test.ts` on Node and Bun with both Certainty files at 100% coverage; any row the job token cannot read recorded as a decision (`rows-not-built-in-full`); CLI only, no workflow change | 1, 4 |
| 19 | feat(ci): report empty-leg runner-minutes and local publish and verify in the certainty report | SPEC "Numbers the scorecard reports" (driver ruling 2026-11-27, decision `criterion-2-rows-built-into-certainty`) | M | Empty-leg runner-minutes per run from the `ci ledger` (lane, partition) fold joined to `Test Plan`, reusing its computation; local publish p95 and verify p50 and p95 on the fleet census with censoring counts, a hosted report showing n=0 with every run censored and the reason; the stale "Not covered" retention reason fixed; 100% coverage on new files; Node and Bun | 15, 18 |
| 17 | docs(goals): certainty-scorecard closeout | evidence | S | 7-night evidence note, fleet census note, reflection, `closeout` | all |

Waves under the three-PR limit: {1, 2, 3}, then {4, 5, 6} as each of the first wave merges, then {7, 10, 11},
{8, 9, 12}, {5b, 13, 14}, then {11b, 15}, then 16, then 18 (driver ruling 2026-11-27), then 17. Slice 10b is unscheduled: it takes a free slot in
any wave after 10 merges and does not gate the closeout.

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status certainty-scorecard completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug certainty-scorecard` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- **First slice:** slice 1 above. It is CLI only; the nightly is slice 4. Name the command, its files and its
  test in that PR, not here.
- **Baseline before after-numbers:** the first certified nightly is the "before" for every sibling goal. Record
  it under `history/` with run ids and aggregates only; never a raw head list with branch names that carry
  session ids.
- **The nightly re-reads main over a 7-day horizon (slice 18):** each capture lists main push runs and reads
  first-parent commits from `until` minus 7 days, so a verdict that lands after its own night (a re-run or a
  re-dispatch) is counted by later nights; `mainHorizon` reports that rate and its day-late verdicts (decision
  `sibling-row-definitions`, superseding the read-once note of decision `certainty-nightly-workflow`).
- **Merge `main` before touching `LaneTimings.ts`:** `goals/ci-lane-economics` edits its shard layouts with
  every partition change.
- **Hand-offs:** slice 2 unblocks route refinement replays in `route-soundness-repair` and `hosted-setup-tax`;
  slice 3 unblocks the WaveOrder re-seed in `local-proof-under-ten`; slice 5 is that goal's scheduler evidence.
- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add certainty-scorecard --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/certainty-scorecard/GOAL.md)" -le 4000
jq . goals/certainty-scorecard/ops/manifest.json
rg -n "certainty-scorecard|GOAL.md|agentLaunchers|packetAnchorDocument" goals/certainty-scorecard
git diff --check -- goals/certainty-scorecard
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug certainty-scorecard`; add a `kind: checkpoint` file there, never edit this block._

### P0 complete; slice 1 (MEAS-01 slice 1 with MEAS-04) in review, 2026-11-10

P0 re-check at a0c7f356af3 is recorded in decision `p0-recheck-at-a0c7f356`. Slice 1 adds `beep ci certainty` (`packages/tooling/tool/cli/src/commands/Ci/Certainty.ts`, `Certainty.schemas.ts`), the per-attempt jobs read with partial-read stamping in `LaneTimings.ts`, and `packages/tooling/tool/cli/test/ci-certainty.test.ts` over two committed real captures. Next startable slices: ROUT-05 slice 1 (slice 2) and MEAS-02 (slice 3); the certainty-nightly workflow (slice 4) starts once slice 1 merges.

Lane claude/jovial-sammet-084b0a

Reverse: Delete this checkpoint and set P0 and P1 back to pending in ops/manifest.json.

### Slice 1 merged; slice 2 (ROUT-05 slice 1) in review, 2026-11-12

Slice 1 (MEAS-01 slice 1 with MEAS-04) merged as #3118; its coverage rows were fixed by #3121 (decision `slice-1-coverage-reds`). Slice 2 maps every hosted job to a lane, a support job or unknown, and adds the conservation census `jobMinutes` to `beep ci route census` (decision `job-attribution-classes`). Next startable: MEAS-02 (slice 3) and the certainty-nightly workflow (slice 4); ROUT-05 slice 2 (PLAN slice 11) and the lane-id map consolidation (slice 14) wait on this slice.

Lane fix/rout-05-partition-map

Reverse: Delete this checkpoint and restore the slice-1 checkpoint as the latest PLAN status note.

### Baselines before d8326d5593 are not comparable (declaration-only builds), 2026-11-13

#3208 merged at d8326d55935849b4bf6fd29ec4ef80327efd6af8 (2026-11-13T05:44:35Z). Library builds are now `tsrs -p tsconfig.json --emitDeclarationOnly` with no Babel step and no JavaScript in a library dist. Every #build cache entry misses once from that commit, and the first cold run is not a regression. Any wall-time, cache-size or dist-size baseline recorded before it is not comparable with a reading after it, and the first certified nightly must be taken after it. Measured by the owning goal over 181 packages: build 80.9 s to 32.9 s, dist 232.5 MB to 147.9 MB (goals/declaration-only-builds/research/2026-11-13-build-after.md).

Reverse: Delete this checkpoint; it records a fact about main and changes no behaviour.

### Certainty nightly is live; first run recorded, 2026-11-13

The workflow from slice 4 (#3266) is on main. Its first run, dispatched for 2026-11-12, certified: run 43433123124, attempt 1, 84 GitHub requests, 2m43s of job time (3 billed minutes), 43 heads judged. Readings for that day: push to every required green over 32 code heads has 14 misses and a p50 of 23.3 minutes with p95 not attained; green-only code heads p50 15.8 and p95 27.9 minutes; main verdict rate 47.1% (8 of 17 non-docs commits, 9 cancelled); runner-minutes per green code head attempt p50 108.7. The row and the aggregates-only summary are under `history/`. This day is before the first countable day (2026-11-14), so P2 has zero of seven nights. Slices on main: 1, 2, 3, 4, 5, 6, 10, 11; in review: 7 (#3263).

Lane docs/certainty-nightly-first-run

Reverse: Delete this checkpoint and the 2026-11-12 row; they record a measurement and change no behaviour.

### Check-lane baselines before 3e822c71c5 are not comparable (check once), 2026-11-13

#3242 merged at 3e822c71c5 (2026-11-13). The root Turbo `check` task now depends on the package's own `build` for declaration-only packages, and their `beep:check` runs the declaration-only build command. Every `check` hash misses once, and the first cold run is not a regression. Build minutes now sit inside the check lane (Heavy / Check and Heavy / Build start together on separate VMs and both compute the build on a cold hash), so a check-lane wall-time or runner-minute baseline from before that commit is not comparable, and the first certified nightly must be taken after it. The cache-qualification and check-census baselines were re-recorded in that PR. `TSRS_FAST` is a global Turbo input and part of tsrs incremental state, so each baseline records whether it was set.

Lane fix/certainty-meas-03-terminations

Reverse: Delete this checkpoint; it records a fact about main and changes no behaviour.

### Slice 6 merged; slice 10 (MEAS-03) reports terminations apart from reds, 2026-11-13

Slice 6 (MEAS-07) merged as #3228. Slice 10 (MEAS-03) classes every economics attempt green, red or terminated in `packages/tooling/tool/cli/src/commands/Yeet/internal/Economics.ts`: a terminated attempt leaves `firstFailure.redAttempts` and its mixes, `attempts.*.classMix` reports the classes, `modeDurations` reports each run mode's elapsed p50 and p95 (final-check included), and a final-check moved-tree refusal is typed `refusal:moved-tree`. The report is `yeet-economics/v3` (decision `terminations-apart-from-reds`, which states the denominator before and after). The admission gate is `packages/tooling/tool/cli/test/yeet-economics-adjudicated.test.ts` over the committed journal `test/fixtures/yeet-economics/adjudicated-terminations.ndjson`, every attempt classified by hand with its reason. Other second- and third-wave slices run in their own lanes.

Lane fix/certainty-meas-03-terminations

Reverse: Delete this checkpoint so the slice-6 checkpoint is the latest PLAN status note, and revert the slice-10 PR.

### Slices 5 and 6 merged; slice 11 (ROUT-05 slice 2) in review: failed jobs keep their steps, uncharged reds become unknown, 2026-11-13

Slices 5 (SCHE-09 slice 1, #3227) and 6 (MEAS-07, #3228) merged; 11 is in review; 7 (PERIL-11 slice 1) and 10 (MEAS-03) started. Slice 11 adds optional `steps` and `tasks` keys to the v1 route corpus row and an origin for every failed job's red; aggregate, setup and harness reds are charged to no lane and reported as unknown in the replay (decision `step-classes-and-red-origins`). The old 2026-09-01..10-30 receipt still replays to 242 skipped lane runs and 0 skipped reds. The 2026-10-31..now capture (slice 12) starts once slice 11 merges, and is the first corpus whose failed jobs carry steps. New slice 11b, after 11, is the producer of per-task outcome records, a `check.yml` change the operator hand-merges; until it lands `tasks` stays absent.

Lane feat/certainty-rout-05-step-outcomes

Reverse: Delete this checkpoint so the slice-6 checkpoint is the latest PLAN status note, and revert the slice-11 commits.

### Slice 14 (MEAS-05 slice 1), merged as #3274: one lane map for every job-name join, 2026-11-13

Slice 14 merged as #3274. It makes `CI_LANE_DESCRIPTORS` the one job-name map: the descriptors gain `jobAliases` and `shardFamily`, and the new `packages/tooling/tool/cli/src/commands/Ci/CiLaneJobs.ts` derives the joins the route census, the lane-timings census, the certainty scorecard, heavy admission and the ruleset governance check read, in place of their own literals (decision `lane-job-map`). #3256's overflow name is the map's one called shard job. The admission gate holds: no existing test changed, `ci-lane-jobs.test.ts` reproduces every answer the replaced mappers gave on a56516d6d30 (fixture `test/fixtures/ci-lane-jobs/job-name-conservation.json`), and the 2026-09-01..10-30 receipt still replays to 242 skipped lane runs and 0 skipped reds. Slice 15 (the ledger fold) can read lanes and shard families from the map.

Lane refactor/certainty-meas-05-lane-map

Reverse: Delete this checkpoint so the certainty-nightly first-run checkpoint is the latest PLAN status note, and revert the slice-14 PR.

### Slice 2 merged; slice 3 (MEAS-02 with DEPS-10) attributes refusals by failure kind, 2026-11-13

Slice 2 (ROUT-05 slice 1) merged as #3141. Slice 3 fixes `actionableLane` in `packages/tooling/tool/cli/src/commands/Yeet/internal/Economics.ts` on the read side: a handler-error verdict names the first unexecuted planned step as `failedStepId` (`Handler.ts`), so refusals were charged to `publish:00-head-install-preflight`. Refusals are now classified first, as rows of the same `actionableLaneMix`: `refusal:lock-bounce`, `refusal:stale-base` (the publish stale-base refusal sentence) and `refusal:closeout` (any red closeout). Then the first failed inner lane, then `failedStepId` only for a `step-exit` failure, then the first failed lane, then `unexecuted` (a handler error that ran no lane) or `unlocated`. Every red attempt stays one row, so the mix total equals `redAttempts` and the WaveOrder `mixSum` check keeps holding; `unchangedFingerprint.byActionableLane` uses the same classes. The writer in `Handler.ts`, `WaveOrder.ts`, `EconomicsSeedSourceView` and the frozen `goals/time-to-certainty/research/economics.json` are unchanged; the re-seed belongs to local-proof-under-ten (YEET-07). Rejected: filtering refusals out of the mix (breaks the `redAttempts` invariant and the seed check) and changing the writer (old journal rows would still carry the preflight id).

Lane claude/determined-morse-ea66a8

Reverse: Revert the slice-3 commit (actionableLane returns to the failed-step fallback) and delete this checkpoint so the slice-2 checkpoint is the latest PLAN status note.

### Slice 4 (MEAS-01 slice 2) in review: the certainty nightly workflow, 2026-11-13

Slices 10 (MEAS-03, #3262) and 11 (ROUT-05 slice 2, #3257) merged; slice 7 (PERIL-11 slice 1, #3263) is in review. Slice 4 (MEAS-01 slice 2) adds `.github/workflows/certainty-nightly.yml`: each night it scores the previous UTC day with `bun run beep ci certainty` from main's code, under the workflow token's `actions: read` and `contents: read`, with a request bound of the token bucket's remaining reads less the 15% reserve, and the run turns red when the report is not certified (decision `certainty-nightly-workflow`). The CLI gains `--summary-out`, an aggregates-only Markdown rendering used as the job summary. The record of each night goes to `history/certainty-nightly.md`, written by the driver from the run's artifact. A workflow change cannot be merged with the orchestrator App token, so the operator merges slice 4 by hand; P2's seven nights start at 2026-11-14, the first whole UTC day after both baseline breaks.

Lane ci/certainty-nightly-workflow

Reverse: Delete this checkpoint so the slice-6 checkpoint is the latest PLAN status note, and revert the slice-4 PR.

### Slice 5 (SCHE-09 slice 1) in review: trimmed admission rows archived and folded, 2026-11-13

Slice 3 (MEAS-02 with DEPS-10) merged as #3176. Slice 5 archives the rows the 200-admission ring trims to UTC day segments kept for 30 days under the admission root, folds them with the live journal in `bun run beep quality scheduler history`, and prunes aged segments in the scheduler reap pass (decision `sche-09-admission-archive`). The SCHE-09 pressure fields are the new slice 5b. local-proof-under-ten can read the retained history before its scheduler levers (SCHE-08, SCHE-07, SCHE-01/02) once every live checkout runs this revision. Still startable in the second wave: the certainty-nightly workflow (slice 4) and MEAS-07 final-check attempt journals (slice 6).

Lane feat/certainty-sche-09-admission-archive

Reverse: Delete this checkpoint so the slice-3 checkpoint is the latest PLAN status note, and revert the slice-5 commit.

### Slice 6 (MEAS-07) journals final-check attempts, 2026-11-13

Slice 3 (MEAS-02 with DEPS-10) merged as #3176. Slice 6 writes every `yeet final-check` run past the dirty-tree refusal to the branch's Yeet attempt journal as a `final-check` attempt, with the receipt it wrote, through `packages/tooling/tool/cli/src/commands/Yeet/internal/FinalCheck.ts` and `AttemptJournal.ts` (decision `final-check-attempt-journal`). The admission gate is `packages/tooling/tool/cli/test/yeet-final-check-journal.test.ts`: unit tests for the terminal rows (pass, red gate, refusal, interrupt, defect, codec round-trip), a scratch-repository run that journals three attempts and folds them in economics, and the ready-gate regression fixture, in which `yeet ready` admits and refuses on the head receipt exactly as before while the journal holds an earlier passing receipt for the same head. Next startable once this merges: PERIL-11 slice 1 (slice 7, export attempt journals on retire) and MEAS-03 (slice 10, terminations apart from reds). Slices 4 and 5 run in their own lanes.

Lane feat/certainty-meas-07-final-check-journal

Reverse: Delete this checkpoint so the slice-3 checkpoint is the latest PLAN status note, and revert the slice-6 PR.

### Slice 7 (PERIL-11 slice 1) files attempt journals on removal, 2026-11-13

Slice 6 (MEAS-07) merged as #3228. Slice 7 files a checkout's Yeet attempt journals in the workstation attempt-journal store before any removal deletes it, and before residue-reap deletes a directory that holds checkouts; `yeet economics --fleet` reads the store as `(retained)`, so retired lanes stay in the fleet census (decision `attempt-journal-store`). The export runs in `packages/tooling/tool/cli/src/commands/Worktree/Worktree.service.ts` (inside the archive fence, before any capture, and before a plain removal), where a copy failure refuses the removal with preservation step `export-attempt-journals`, and in `packages/tooling/tool/cli/src/commands/Worktree/internal/ResidueReap.ts`, where it keeps the directory with skip reason `journal-export-failed`. The admission gate is `packages/tooling/tool/cli/test/yeet-attempt-journal-store.test.ts`: retire against a planted copy failure, retire, restore from the archive ref, retire again (a duplicate import that appends only the new attempt), residue-reap with `maxAgeDays: 0`, residue-reap before a retirement, and a Codex worktree removal, with a fleet census after each step that holds each (runId, attemptId) once. Prune: the store has none; once it passes 256 MB, a prune needs its own decision (the store held 0 bytes at landing; the workstation's 371 live journals total 8.9 MB). Next startable once this merges: PERIL-11 slices 2 and 3 (slices 8 and 9).

Lane fix/certainty-peril-11-journal-export

Reverse: Delete this checkpoint so the slice-6 checkpoint is the latest PLAN status note, and revert the slice-7 PR.

### Slice 8 (PERIL-11 slice 2) in review: T3 root row and monitor waits apart, 2026-11-13

Slices 1 to 7, 10 and 11 merged (7 as #3263, 4 as #3266); the certainty nightly is live and its first run is recorded (#3270). Slice 8 (PERIL-11 slice 2) adds the T3 Code worktree root to the intended `roots.json` list in `docs/runbooks/fleet-roots-and-registry.md`, makes `yeet economics --fleet` read a checkout reachable through two roots once, and reports monitor waits apart from local work: a fourth attempt class `monitor`, local-work `modeDurations`, lane populations without wait lanes, and a `monitorWait` section in `yeet-economics/v4` (decision `peril-11-slice-2-t3-root-and-monitor-waits`). The admission gate is `packages/tooling/tool/cli/test/yeet-economics-fleet-roots.test.ts` and `packages/tooling/tool/cli/test/yeet-economics-monitor-wait.test.ts`. The workstation's own `roots.json` is not written: configured mode drops 8 orphaned lanes whose clones were deleted, so filing their journals in the attempt-journal store comes first. Next startable: PERIL-11 slice 3 (slice 9).

Lane chore/certainty-peril-11-fleet-roots

Reverse: Delete this checkpoint so the slice-7 checkpoint is the latest PLAN status note, and revert the slice-8 PR.

### Slice 10b: residual handler errors typed and located, 2026-11-14

Slice 10b (MEAS-03 slice 2) types the handler errors slice 10 left `unlocated`. `YeetCommandError` carries an optional `handlerErrorKind` from the closed `YeetHandlerErrorKind` domain (`publish-input`, `review-threads`, `github-rate-limit`, `github-transport`), set at the publish input and review-thread raise sites and read from a `GitHubError` cause by its structural kind; the run verdict records it. `packages/tooling/tool/cli/src/commands/Yeet/internal/Economics.ts` locates such a red, after the lane and step tiers and before `unexecuted`, as `refusal:publish-input`, `refusal:review-threads`, `github:rate-limit` or `github:transport`, reading the raise sites' sentences for rows written before the key existed; `unlocated` stays the unknown bucket (decision `handler-errors-typed-and-located`). On the workstation fleet 133 of the 160 `unlocated` reds are now located and 27 stay unknown, with `redAttempts` and the mix total unchanged at 1201. The admission gate is `packages/tooling/tool/cli/test/yeet-economics-handler-errors.test.ts` over the committed journal `test/fixtures/yeet-economics/adjudicated-handler-errors.ndjson`. Slice 10b is unscheduled and does not gate the closeout.

Lane fix/certainty-type-unlocated-errors

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-10b PR.

### Slice 15: ledger fold with absent-source rows, 2026-11-14

Slice 15 (MEAS-05 slice 2) adds `beep ci ledger`, a read-only fold of named workflow runs into rows at (lane, partition) grain over the slice-14 lane map, with the run's lane, support and unknown minutes summing to its total and every Test Unit and Test Integration partition row judged `selected`, `empty` or `undetermined` against the run's Test Plan output (decision `ledger-fold-absent-sources`). Rerun copies are dropped, skipped jobs and wrappers are counted apart, and an aggregate that ran is its own row beside its partitions, so no minute is counted twice. The local and per-task sources (turbo tasks, final-check journals, economics lanes, PSI) are `absent` rows. The admission gate holds on three Check runs read 2026-11-14 and committed as `packages/tooling/tool/cli/test/fixtures/ci-cost-ledger/reference-runs.json`: 43604442987 (full matrix, 307.1 job-minutes), 43585338714 (documentation only, 7.1) and 43605277972 (an empty `int-rest` leg of 1.97 min) each map 100% of their job-minutes to a lane or a named support job (lane share 99.4%, 78.2% and 98.2%), and `packages/tooling/tool/cli/test/ci-cost-ledger.test.ts` holds an umbrella, wrapper and rerun fixture with no double count. MEAS-08 can now join pressure samples onto ledger rows.

Lane feat/certainty-ledger-fold-absent-sources

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-15 PR.

### Slice 16: PSI samples joined, 2026-11-14

Slice 16 (MEAS-08) adds a `pressure` section to `yeet economics` (decision `psi-join-onto-attempts`). It joins the PSI recorder samples (`safe-pressure.jsonl`) onto each local attempt by time window, and the SCHE-09 slice 2 stamps on admitted and released rows by attempt id, grouped into leases by nonce. Nothing new is sampled, stamped or written, and the closeout summary reads neither source. Each joined field is present or absent with its reason (remote host, source unread, untimed, outside the recorder span, no samples in the window, no admission row, no row for the transition, unstamped). The `psi-recorder` and `admission-journal` source rows read `present` only when every line or row was decoded, the cost ledger's rule, now shared as `ciLedgerSourceStatus`. Fleet-host attempts count as `remote-host` and are never listed. The ledger's `psi` row stays `absent`, with the reason that hosted runners are not the sampled host. Proof: `packages/tooling/tool/cli/test/yeet-economics-pressure.test.ts`, fixtures only, on Node and Bun. MEAS-08 is built.

Lane feat/certainty-join-psi-samples

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-16 PR.

### Slice 5b: capacity and host pressure on admission rows, 2026-11-14

Slice 8 (PERIL-11 slice 2) merged as #3273 and slice 14 (MEAS-05 slice 1) as #3274. Slice 5b (SCHE-09 slice 2) is in review: admitted and v3 released rows carry an optional `pressure` stamp (capacity, active and queued tokens, MemAvailable, PSI some avg10 for cpu, memory and io, and unadmitted agent-runs.slice memory), written only while the admission protocol's new `pressure` key is on (`bun run beep quality scheduler protocol --pressure on`). `quality scheduler history` counts the stamped rows and `--json` lists them (decision `sche-09-pressure-stamps`). The key needs no reader census, because every revision ignores it and keeps the row's bytes, so it can go on once this slice merges. From then on local-proof-under-ten's scheduler levers (SCHE-01, SCHE-02, SCHE-04, SCHE-07) can read capacity at admit and release from the retained history. With 5b merged, both SCHE-09 PR slices have landed.

Lane feat/certainty-admission-pressure-fields

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-5b PR.

### Slice 9: host and seat fields, read-only fleet read, 2026-11-14

Slices 10b (MEAS-03 slice 2) and 5b (SCHE-09 slice 2) merged as #3342 and #3344. Slice 9 (PERIL-11 slice 3) is built: attempt-started rows carry optional `host` (the writer's short host label) and `seat` (`codex`, `claude-code` or `unknown`, the provenance footer's harness vocabulary), every attempt mix gains `hostMix` and `seatMix` (`unrecorded` for older rows), and `yeet economics --fleet-hosts` reads the hosts in the fleet's `hosts.json` over their existing ordinary SSH wrappers, one at a time, with one read-only `find`/`tail` command each, folding the printed journals in memory and reporting only per-host receipts in `scope.hosts` (decision `peril-11-slice-3-host-seat-fleet-hosts`). An unreachable host is a receipt with its reason (`timeout`, `connection-failed`, `route-failed`, `spawn-failed`, `output-truncated`, `refused-command`) and never fails the read. The admission gate is `packages/tooling/tool/cli/test/yeet-attempt-journal-host-seat.test.ts` (a mixed-revision fixture with rows from origin/main's encoder: both revisions decode, origin/main's reader reads the new rows, retention keeps their bytes) and `packages/tooling/tool/cli/test/yeet-economics-fleet-hosts.test.ts` (a fake SSH executor that dies on any command but the exact read, five hosts covering every status, the store dedupe, branch narrowing, and a report that holds no raw row). No live fleet read was run; the workstation has no `hosts.json` yet. With slice 9, all three PERIL-11 PR slices are built; the fleet census across a lane retirement is P2 evidence.

Lane feat/certainty-fleet-host-fields

Reverse: Delete this checkpoint so the slice-5b checkpoint is the latest PLAN status note, and revert the slice-9 PR.

### Slice 11b (ROUT-05 slice 2b): per-task outcome records, 2026-11-18

Slice 11b (ROUT-05 slice 2b) adds `beep ci task-outcomes` and two steps in each lane job that runs Turbo, `Record Turbo task outcomes` (continue-on-error) and `Upload Turbo task outcomes` (artifact `task-outcomes-<run>-<attempt>-<job>-<key>`), mirrored into `shard-overflow.yml`; `heavy.yml` is untouched (decision `task-outcome-records`). The route capture reads a run's records only when it has a failed job, fills `HostedJob.tasks` on those jobs, and counts the reads in the receipt's optional `taskOutcomeReads`. The admission gate is `packages/tooling/tool/cli/test/ci-task-outcomes.test.ts`: exit-code mapping and precedence, the command over two run summaries, the REST read of a zipped record (other attempts and expired artifacts skipped, two requests counted), and a capture with a seeded failing task (`task`), a seeded setup failure with no record (`setup`), an overflow-named job whose tasks passed (`harness`) and a passing job whose record is not attached, loaded back under `route-corpus/v1`. A workflow PR: the operator merges it by hand in the held set, after #3302, turbo-cache stage 2 and P5's overlap and before window 6 starts (operator ruling 2026-11-18, ci-lane-economics decision `window-5-preview-restart`); slice 11b merges last, after slice 13 (#3367). Slice 12's 2026-10-31..now capture predates the producer, so its failed jobs keep `tasks` absent.

Lane feat/certainty-11b-task-outcomes

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-11b PR.

### Slice 12: route corpus captured through 2026-11-17 under the reserve, 2026-11-18

Slice 12 (ROUT-05 slice 3) is built. `beep ci route capture` holds each GitHub call while the capture identity's `core` bucket is below `github-budget-ledger`'s 15% reserve, counts every response, and reads a run's jobs in pages of 30 after a 502 (decision `route-capture-reserve-gated`). The corpus receipt now covers 2026-09-01..2026-11-17: 10,435 runs, sha256 `d8328a6dd060…`, 4,107 runs beyond the old receipt, captured in five checkpointed bursts for 8,282 metered responses. The first corpus whose failed jobs carry steps: 4,439 in the new window. Census conservation holds: lane, support and unknown jobs and minutes sum to the totals (315,252 jobs). Unknown is 2.4% of job time overall and 0.84% on the new window, all retired `Shadcn Lint` (folded into Repo Sanity by #3117) and two unexpanded conditional names on skipped jobs. With slice 12, ROUT-05 is landed except the per-task outcomes of slice 11b.

Lane t3/certainty-scorecard-route-capture-2026-10-31

Reverse: Delete this checkpoint so the slice-9 checkpoint is the latest PLAN status note, and revert the slice-12 PR.

### Slice 13 (MEAS-06): Test Unit timings on every event, 2026-11-18

Slice 13 (MEAS-06) adds `beep ci unit-timings` and two steps in the existing `test-unit-shard` job, `Project Unit test timings` (continue-on-error) and `Upload Unit test timings` (artifact `unit-timings-<run>-<attempt>-<partition>`), so every event leaves per-package and per-file timings where the raw reports upload only on failure (decision `unit-timings-every-event`). Every executed package invocation is a row, a red shard's rows included, and `unitTimingCensus` judges executed files against the sealed manifest's `expectedTestFiles` by event, adding a sharded package's partitions toward one selection. The same two steps go into `shard-overflow.yml`'s job, which `ci-shard-overflow.test.ts` holds identical to the hosted shard; `heavy.yml` is untouched. The admission gate is `packages/tooling/tool/cli/test/ci-unit-timings.test.ts`: a sealed shard with a two-invocation package (rows match their selection), a red shard with an unreadable report (rows kept, unsealed), a selected invocation with no report (missing, unmatched), a two-shard package on push and pull_request (events apart, the short pull-request run unmatched), and the command stamping the Actions run identity. The cache audit is clean, so no baseline is re-recorded. A workflow PR: the operator merges it by hand in the held set, after #3302, turbo-cache stage 2 and P5's overlap and before window 6 starts (operator ruling 2026-11-18, ci-lane-economics decision `window-5-preview-restart`); slice 13 merges ahead of slice 11b.

Lane feat/certainty-13-unit-timings

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-13 PR.

### Slice 18: the sibling-goal rows and the 7-day main horizon, 2026-11-27

Slice 18 (driver ruling 2026-11-27) adds to `beep ci certainty`, in its JSON report and its aggregates-only summary, the rows of SPEC "Numbers the scorecard reports" that no slice had built. They are `heavySlotMinutes`, `heavyQueue`, the heavy-wait `admissionToHeavy.p95Minutes`, `lintPolicyWall`, `propertyLaws`, `firstWavePickup`, `mainCancels` (with `mainRuns[].cancelActor`, the `CiCertaintyCancelActor` literal domain), `replayInputs` (with `mainRuns[]` job counts) and `mainHorizon`. The capture re-reads main over 7 days and reads the jobs of the window commits' push runs. A partial read of those jobs refuses certification. Corpora captured earlier still decode, with no horizon and unread cancel actors. Row definitions are in decision `sibling-row-definitions`; the two parts the job token cannot read are in `rows-not-built-in-full`. The admission gate is `packages/tooling/tool/cli/test/ci-certainty.test.ts`, which passes on Node and Bun with `Certainty.ts` and `Certainty.schemas.ts` at 100% coverage. It folds the new rows over a synthetic corpus, pins them on the committed post-#3030 capture (Lint Policy wall p95 11.97 min over 14 jobs, heavy-queue p95 3.23 min over 46, PR first-wave pickup p95 7.97 min over 15), attributes all four cancel actors, and covers the late-arrival horizon and the live capture's main job reads. This is a CLI change only: the nightly workflow is unchanged, and its next run reports the rows. That unblocks `main-verdict-every-commit` slice 2 (its stop condition on first-wave pickup and heavy wait) and `heavy-pool-diet`'s P2 readings.

Lane feat/certainty-scorecard-rows

Reverse: Delete this checkpoint so the previous checkpoint is the latest PLAN status note, and revert the slice-18 PR.

### Slice 19: empty-leg runner-minutes and local publish and verify in the certainty report, 2026-11-27

Slice 19 (decision `criterion-2-rows-built-into-certainty`) adds the last two rows of SPEC "Numbers the scorecard reports" to `beep ci certainty`, in its JSON report and its aggregates-only summary.

- `emptyLegs` (ROUT-01): empty-leg runner-minutes per code-head check.yml run. Each run goes through the cost ledger's own fold (`foldCiLedgerRun`), so the (lane, partition) join to `Test Plan` is the ledger's, not a copy of it. The capture reads each window run's Test Plan and catch-all partition logs through `readCiLedgerRunLogs`, which `beep ci ledger` now reads through too, and stores them on the run as `ledgerLogs`. The log reads come after every job read and are charged to `--max-requests` before they are sent. A run whose reads the bound refuses keeps no logs, so its legs are undetermined. A log read can never make a head api-partial. The row reports runs, undetermined runs and empty legs beside the distribution. Undetermined runs are left out of the distribution, not counted as zero.
- `localProof` (`local-proof-under-ten`): local publish and verify on the fleet census, with attempts, measured and censored counts and p50 and p95 minutes. The row is always present. With `--fleet` the capture folds this workstation's journals through `collectYeetEconomicsReport`, the fold behind `yeet economics --fleet`, into the corpus's `fleetLocalProof`. Without it, as on the hosted nightly, the row is `not-read`: n=0, every run censored, and the reason that the hosted runner cannot read workstation journals and the source of record is `beep yeet economics --fleet`.
- "Not covered" no longer lists local publish and verify. The fleet-host item now says `--fleet` reads this workstation's checkouts and T3 lanes, never the remote hosts.

Corpora captured earlier still decode. Their runs carry no `ledgerLogs`, so their legs read undetermined. The admission gate is `ci-certainty.test.ts` with `ci-cost-ledger.test.ts` and the economics suites, passing on Node and Bun. `Certainty.ts`, `Certainty.schemas.ts`, `CostLedger.ts` and `CostLedger.schemas.ts` are at 100% file-scoped coverage. This is a CLI change only and the nightly workflow is unchanged. Each night now reads about two more logs per code-head check.yml run. Criterion 2 stays unticked until the first nightly after this merge shows every row.

Lane feat/certainty-scorecard-slice-19

Reverse: Delete this checkpoint so the slice-18 checkpoint is the latest PLAN status note, and revert the slice-19 PR.

### Criterion 2 met: the 2026-11-27 nightly shows every scorecard row, 2026-11-29

The scheduled certainty-nightly run 46150526144 ran as attempt 1. It was created 2026-11-28T13:37Z, concluded success and certified. It made 372 GitHub requests over 3 job minutes. It ran on main 269e33d989, which contains #3647's merge 3d120cf8af. Its artifact `certainty-report-2026-11-27-attempt-1` scores the window 2026-11-27T00:00Z to 2026-11-28T00:00Z. It is the first report scored by slice 19's code and the first that shows all 14 rows of SPEC "Numbers the scorecard reports":

- Push to every required green, code heads (SLO): n=63, 4 misses, 18 superseded, p50 28.1 min, p95 not attained.
- Green-only p95: 50.0 min. Push to Yeet-mergeable is reported beside it.
- Coverage verdict p95: 21.6 min.
- Runner-minutes per head attempt, split GitHub-hosted and managed: green code head attempts p50 211.7, p95 340.1.
- Heavy slot-minutes p50 19.4, and heavy-queue p95 35.8 min.
- Lint Policy wall p95 10.6 min, and Property Laws p95 6.9 min.
- Main verdict rate 52.7% (29 of 55), and 52.6% over the 7-day horizon. Cancel actors: 28 concurrency queue, 0 explicit.
- PR first-wave pickup p95 0.6 min, heavy-wait p95 29.8 min, and the replay inputs.
- Superseded-head runner-minute share: 23.3%.
- Admission-to-Heavy p50: 12.9 min.
- Owner-scoped Test Unit selection share: 31.3%.
- Empty-leg runner-minutes: 81 code-head check.yml runs, 2 undetermined, 56 empty legs, p50 2.5 min, p95 4.7 min.
- Local publish and verify: `not-read`, n=0, every run censored, with the reason, as decision `criterion-2-rows-built-into-certainty` rules for a hosted report.

The night's row is in `history/certainty-nightly.md` and its aggregates-only summary in `history/certainty-nightly/2026-11-27.md`. This night ticks acceptance criterion 2.

Lane goals/certainty-scorecard-completed

Reverse: Delete this checkpoint and untick acceptance criterion 2.

<!-- beep:decisions:end -->
