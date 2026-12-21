# Main Verdict Every Commit Plan

## Status

Status: `in-progress`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Land the cancel ban (slice 1) and settle the facts the later slices need: which scorecard fields report main verdicts, first-wave pickup, heavy wait and cancel attribution; whether the re-run API accepts a cancelled push run. | Slice 1 merged; each fact recorded as a decision file or a `history/` note with its evidence. |
| P1 Implement | in-progress | Slice 4 re-dispatch implementation follows the replay admission at the approved cap of 5. | Each slice merged, or refused by its gate and the refusal recorded. When slice 4 ships, record its deployment time as the start of P2b for the seven-day production read before goal closeout. |
| P2 Verify layout | complete | Measure the deployed layout over seven and fourteen days. | Both hosted reads are recorded under `history/` with the residual to 95% assigned to `merge-queue-activation`. |
| P2b Verify re-dispatch | pending | Measure the first seven full days after slice 4 deploys. | Record the non-docs main verdict rate and its residual to 95% under `history/`. Compare PR first-wave pickup p95 and heavy-wait p95 with the seven days before the layout. Each may regress by at most one minute. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Slices

PR-sized, in landing order. At most three of this packet's PRs are open at once: slice 1 lands alone, slices 2
to 4 may be open together. Every slice touching `.github/workflows/` is merged by its owner with the
workflow-scoped user token (the orchestrator's App token cannot merge it) and freezes coverage rows at base:
plan the S11 path and re-record the cache-qualification baseline in the same PR. Per-SHA concurrency groups
are not a slice: the per-commit verdict is handed to `merge-queue-activation` (`verdict-placement`, D28).

| # | Slice (PR title) | Lever | Size | Admission gate | Depends on | Revert |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `docs(agents): never cancel refs/heads/main runs` (one clause in the AGENTS.md "Inherited reds" bullet; the "Red check" and "Queue starved" rows of the orchestrate skill) | HOST-01 a | S | none; carry another ready always-loaded edit in the same PR only if it is ready the same day | nothing | `git revert` of the commit; docs only, so the orchestrator may merge it |
| 2 | `feat(ci): replay main merge timestamps against the hosted ceiling and heavy pool` (a planned replay subcommand on `@beep/repo-cli` plus the report under `history/`, published as input for `merge-queue-activation`'s owner) | replay | M | the current-layout replay is calibrated against the scorecard's measured week, and the report states the calibration error, before any projection is used | scorecard: main verdict rate, per-run job counts, PR first-wave pickup and heavy wait | revert the command; the report stays as evidence |
| 3 | `perf(ci): throughput partition layout for main push runs` (push branch of the Test Plan job, the partition generator, a census-parity test) | HOST-01 b | M; L if heavy lanes change | canonical test-id census equals the full profile exactly; every push leg projected, from measured file seconds, to finish inside its 20-minute shard timeout (`timeout-minutes` on the `test-unit-shard` and `test-integration-shard` jobs); Coverage Regression still gets every push manifest; the replay with the layout shows PR first-wave pickup p95 and heavy-wait p95 regressed by at most 1 min and reports projected heavy slot-hours per day | 2; `main` merged | revert PR: the push branch publishes every partition again (`test-plan` job, `Publish partition plan` step, env `ALL_TEST_UNIT_PARTITIONS` and `ALL_TEST_INTEGRATION_PARTITIONS`) |
| 3b | only if the replay says heavy lanes must batch on push: additive `heavy.yml` layout under a migration name, then a retiring PR | HOST-01 b | M + S | post-merge Heavy probe on each merge SHA (`docs/runbooks/ci-hosted-settings.md`) | 3 | the retiring PR is not opened; revert the additive PR |
| 4 | `feat(ci): re-dispatch missing main verdicts beside rerun-runner-loss` (a separate job on the same `workflow_run` trigger plus a planned re-dispatch subcommand) | HOST-01 c | S | decision tests: re-run only when no main Check run is queued or pending, newest unverdicted non-docs SHA first, attempt ceiling, docs-only and PR runs refused, kill switch honoured; the replay, run with re-dispatch included, shows PR first-wave pickup p95 and heavy-wait p95 regressed by at most 1 min | 2; scorecard main census; merge `main` after yeet-monitor-app-identity 3a if it is open | set the kill-switch repository variable to `false`, then revert the PR |

Slices 2 and 3 deliver the layout `merge-queue-activation` waits on and the replay published for its owner;
with slice 4 they complete `ci/main-verdict`. Tell the `explorations/github-merge-queue` owner when the layout
lands and the replay is published.

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status main-verdict-every-commit completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug main-verdict-every-commit` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add main-verdict-every-commit --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.
- **Dependency:** requires `ci/certainty-scorecard` for every number. Slice 1 needs nothing and starts now.
  Read the pre-change week's main verdict rate before slice 1 merges if the scorecard already reports it;
  otherwise record the start date so the scorecard can read it later.
- **Order constraints:** cancel ban, then replay and layout, then re-dispatch (D7 as amended by D28); the
  replay counts the job-adding and job-removing levers that have landed (D19) and uses the approved heavy cap
  of 5 for slice 4 admission (D11, amended by `raise-heavy-fleet-cap`).
- **Shared files:** `.github/workflows/check.yml` (every CI goal), `.github/workflows/rerun-runner-loss.yml` and
  `RunnerLossRerun.ts` (yeet-monitor-app-identity 3a), the Test Plan job and `vitest.shards.json`
  (ci-lane-economics), `AGENTS.md` (local-proof-under-ten's PERIL-09) and `.claude/skills/orchestrate/SKILL.md`
  (local-proof-under-ten's PERIL-10). Merge `main` before each push to these files; whichever lands second
  merges `main` first. `merge-queue-activation` will later rewrite the merge doctrine in `AGENTS.md` and the
  orchestrate and yeet skills.
- **Evidence:** every window read (dates, command, numbers) goes under `history/`, never raw run dumps.

## Verification Commands

```sh
test "$(wc -m < goals/main-verdict-every-commit/GOAL.md)" -le 4000
jq . goals/main-verdict-every-commit/ops/manifest.json
rg -n "main-verdict-every-commit|GOAL.md|agentLaunchers|packetAnchorDocument" goals/main-verdict-every-commit
git diff --check -- goals/main-verdict-every-commit
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug main-verdict-every-commit`; add a `kind: checkpoint` file there, never edit this block._

### Main cancel ban starts 2026-11-10; anchor for the before/after verdict reads, 2026-11-10

Slice 1 (HOST-01 a) adds the ban to the AGENTS.md Inherited-reds bullet and the orchestrate skill's Red check and Queue starved rows: the unblocker cancels pull-request runs only, never a `refs/heads/main` run, queued or running. No certainty scorecard is on `main` yet (MEAS-01 slice 1 is unmerged), so the pre-change main verdict rate cannot be read now. The ban's start date is 2026-11-10 (UTC, the day this PR merges): the 7-day before window is 2026-11-03 to 2026-11-09 and the 7-day after window, which is also the first zero-agent-cancel window, is 2026-11-11 to 2026-11-17. The scorecard reads both once it reports the main verdict rate and cancel attribution; slice 2 (the replay) waits on those numbers.

Update 2026-11-13: #3118 has since put `beep ci certainty` on `main`. It reports the main verdict rate but not cancel attribution, first-wave pickup p95 or heavy-wait p95 (decision `scorecard-field-census`); the before-window read is in `history/2026-11-13-pre-ban-main-verdict-rate.md`.

Lane docs/main-cancel-ban

Reverse: Revert the cancel-ban PR and delete this checkpoint; the before/after reads then have no anchor.

### Cancel ban enforced by the cancel commands, 2026-11-12

Post-merge review of #3111 found that the ban was doctrine only: `yeet gh checks cancel-queued` (`runYeetGhChecks`) and the merge gate's post-merge `cancelMergedHeadRuns` cancelled every active run on a head sha, so a PR head equal to a commit with a live main push run would have its main run cancelled. `GithubWorkflowRunRecord` now carries `event` and `headBranch` from the actions/runs payload, and both commands cancel only runs `isAgentCancellableWorkflowRun` accepts (event `pull_request` or `pull_request_target`). A push, merge_group, scheduled or unreported-event run is left alone. A recorded-payload test pins a main push run on the PR head sha as kept.

Lane fix/cancel-queued-pr-runs-only

Reverse: Revert the PR; the ban then rests on the AGENTS.md clause and the orchestrate skill alone.

### P0 complete; P1 held until the scorecard reports first-wave pickup and heavy wait, 2026-11-13

P0 Research is complete: slice 1 merged (#3111, guard #3140), and each P0 fact is recorded with its evidence: decision `scorecard-field-census` (which scorecard fields report main verdicts, first-wave pickup, heavy wait and cancel attribution), decision `rerun-api-cancelled-push-runs` (the re-run API and cancelled push runs) and the history note `2026-11-13-pre-ban-main-verdict-rate`. P1 stays pending: slice 2 (the replay) is held under SPEC "Stop Conditions" because the scorecard cannot report first-wave pickup or heavy wait, and slices 3 and 4 gate on the replay. The two measured days of Check runs (decision `check-run-queue-measurements`) are calibration input for the replay, not a substitute for the scorecard.

Lane claude/amazing-swirles-67011b

Reverse: Set P0 back to in-progress and delete this checkpoint if a P0 fact is found unrecorded.

### P1 complete: slices 1 to 3 merged, slice 4 refused by its gate, 2026-11-29

Slice 4 (HOST-01 c) was refused by its admission gate before any workflow was built (decision `slice-4-redispatch-refused-at-cap-two`, history note `2026-11-29-redispatch-admission`). The `redispatch` scenario passes the 1-minute pickup and heavy-wait bounds at the fit and its four neighbours, but at the cap-2 pair it offers the heavy pool more work. Only the replay scenario, its offered-heavy-demand and re-dispatch readings, and the evidence land. With slice 1 (#3111, guard #3140), slice 2 (#3667) and slice 3 (#3669) merged and slice 4 refused with its refusal recorded, every P1 slice is settled and P1 Implement is complete. Slice 3b was not triggered: the heavy-lane batching question was reported to the driver. The open residual is the operator money question on heavy capacity above cap 2. Next: P2 Verify (the 7- and 14-day scorecard windows), which this lane does not start.

Lane t3/main-verdict-redispatch

Reverse: Set P1 back to in-progress and delete this checkpoint if the operator raises the heavy cap and slice 4 is re-admitted.

### P1 reopened for slice 4 at the approved heavy cap, 2026-11-29

The operator approved a heavy cap of 5, and the CI goals driver applied it live. The cap-five replay passes the paired pickup and heavy-wait bounds at the fit, its four neighbours and the approved policy cap. P1 returns to in-progress for slice 4 implementation. P2 still needs the 7- and 14-day hosted scorecard windows. See decision `raise-heavy-fleet-cap` for the ruling and replay.

Reverse: If the cap returns to 2 and slice 4 is refused again, restore P1 to complete and record the renewed refusal.

### P1 started; slice 2 replay published, 2026-11-29

P1 Implement is in progress. Slice 2 is released (decision `replay-stop-condition-lifted`) and built: `beep ci main-replay` in `@beep/repo-cli` replays a cached certainty corpus against the hosted 60-job ceiling, the heavy pool and the main concurrency group, fits the current layout over a heavy-slots × boot grid, and states the calibration error before any projection. The first report is `history/2026-11-29-merge-timestamp-replay.md` (2026-11-21..27). Next: slice 3 (the throughput layout) and slice 4 (re-dispatch) each add a `CiMainReplayScenarioId` literal and are admitted by paired deltas, not by the calibration error (decision `replay-gate-reads-paired-delta`). The policy projection at heavy cap 2 does not carry the week's heavy demand; that gap is reported, not acted on (decision `heavy-pool-stays-cap-two`).

Lane t3/ci-main-verdict-replay

Reverse: Set P1 back to pending and delete this checkpoint if the replay report is withdrawn.

### Slice 3 throughput layout admitted by its gate; heavy pool stays the binding constraint, 2026-11-29

Slice 3 (HOST-01 b) passed every part of its admission gate on the 2026-11-21..27 corpus (history note `2026-11-29-throughput-layout`). A push runs the full profile as 27 legs instead of 44 partition jobs, from `ciPushLegs` over the committed partition table. The census-parity test pins the canonical test-id census to the full profile. Every leg is projected at 944 s or less against the 960 s budget, and its worst real same-run sum is 1073 s against the 1200 s timeout. Every partition still writes its own coverage manifest. The `throughput-layout` replay paired delta is at most +0.70 min at the fit, at its four neighbours and at the cap-2 pair, which is read under decision `cap-two-pair-reads-heavy-demand`. Heavy slot-hours per day are unchanged: 23.3 at the fit and 16.2 at cap 2. The main verdict count is also unchanged (85 of 192 at the fit), because heavy capacity binds. Whether heavy lanes should batch on push (slice 3b) is reported to the driver and not built. Next: slice 4 (re-dispatch).

Lane t3/main-push-throughput-partitions

Reverse: Revert the slice-3 commit (the push branch publishes every partition again) and delete this checkpoint.

### Seven-day main verdict rate reached 62 of 75, 2026-12-06

The certified seven-day read measured 82.67% of non-docs main commits with a verdict. All 13 losses were attributed to the concurrency queue. The residual to 95% is 12.33 percentage points and belongs to merge-queue-activation. The new replay fit underestimates the measured verdict count by four, first-wave pickup p95 by 1.40 minutes and admission-to-heavy p95 by 3.72 minutes. At the fit, paired re-dispatch adds 12 simulated verdicts. See history/2026-12-06-7-day-verdict-read.md for the corpus bounds, cancellation runs and replay inputs. P2 verification continues through the December 13 read.

Reverse: Supersede with the fourteen-day hosted read on December 13.

### Fourteen-day main verdict rate reached 70 of 83, 2026-12-13

70 of 83 non-docs main commits had a verdict (84.34%). The residual to 95% is 10.66 percentage points (9 additional verdicts at this denominator) and belongs to merge-queue-activation. The D9 smoke-per-PR candidate remains gated. Of 13 cancelled main runs, 13 were attributed to the GitHub concurrency queue, 0 to explicit cancellation, 0 were unattributed and 0 unread. The seven- and fourteen-day reads complete the scheduled P2 layout verification. P2b is pending. When slice 4 ships, record the next seven full days of main verdicts, PR first-wave pickup p95 and heavy-wait p95 under history/ before closing the goal. P1 remains in progress under the November 29 cap-five decision until slice 4 re-dispatch ships.

Reverse: Supersede with a certified read anchored at the next deployment.

### Select the newest operationally eligible missing-verdict SHA, 2026-12-21

Parent-reviewed Greptile P1 on draft PR 3803 identified starvation: a cancelled head was selected before checking its total per-SHA attempt budget and prior claims. The decision now validates both complete snapshots and all census joins and dates first, rejects ambiguous original event ordering globally, then chooses the first candidate in original Check creation order with an available summed attempt budget and no prior claim. Exhausted and claimed SHAs are skipped without bypassing global evidence checks; tied or inconsistent evidence on skipped candidates still refuses. An empty candidate set retains no-eligible-push; when every candidate is operationally ineligible, the newest candidate retains its specific expired-run, attempt-bound or already-proposed reason. Fixtures cover exhausted/claimed newest candidates, mixed sets, several available older commits, summed per-SHA ceilings, ties and invalid skipped evidence. The patch remains offline/default-off, with no live read, write, rerun, workflow or scheduler integration. Independent review is required before this local correction is pushed. Existing activation and hosted observation gates remain open; P1 remains in progress and P2b pending.

Lane feat/main-verdict-offline-decision-20261221

Reverse: Revert this selection correction; keep the offline decision inactive and the starvation finding open for repair.

### Validate the whole offline main census before ordering missing verdicts, 2026-12-21

Independent review found that validating only the selected row could overlook another missing open or cancelled run, git committer time was not event ordering, and reused census run IDs were unbounded. The staged decision now validates every census row against the complete main Check listing before selection and refuses missing, mixed-SHA, extra or contradictory joins and stale open claims. It locally reuses CiCertaintyMainRow fields with canonical lowercase 40-digit SHAs and at most 1000 positive integral run IDs. The normalized ordering contract uses original Check workflow-run created_at values reported by GitHub Actions REST (workflow-runs#get-a-workflow-run), not git %cI, update timestamps or run IDs; equal run creation timestamps refuse rather than invent an order. This orders the observed original Check events and does not reconstruct an unavailable push delivery timestamp. Normalized referenced_workflows must be an explicit array: never-started REST runs may expose null or absent fields, which a future bounded offline capture adapter must handle without inventing workflow SHAs or granting completeness by default. No REST capture, live rerun, automation or workflow is added. All prior kill-switch, attempt, freshness, race, idle-main and claim controls remain. The impossible empty-selected-run branch is removed by carrying the actual selected run with each candidate. Independent review, real capture and claim integration, later activation and post-activation scorecard proof remain open; P1 stays in progress and P2b remains pending.

Lane feat/main-verdict-offline-decision-20261221

Reverse: Revert the correction and its checkpoint; keep slice 4 inactive and the prior implementation under review.

### Validate original run dates against each evidence capture, 2026-12-21

Independent recheck found that a run updated after the initial capture but before the recheck could pass the earlier date guard. Both snapshots now validate every main Check run against its own capturedAt, including non-selected census rows and completed runs outside the census. A happy path with distinct legitimate capture times and the reported future-of-initial-capture case are deterministic fixtures. The base-scoped Fallow audit also exposed introduced complexity in the decision entry point and census callback. Named control, snapshot, row-verdict and candidate stages now apply the same fail-closed controls within existing thresholds; no root inputs, thresholds, baselines or manifests change. Fallow audit and health against 429877dbf4 pass with zero findings; the actual Go compiler reports effect-tsgo 0.74.4 and validates the relevant package. This remains a staged offline proposal, with no workflow, raw REST adapter, live read/write integration, rerun or automation. Independent review and the existing activation, exclusive-claim, immediate revalidation and hosted scorecard gates remain open. P1 stays in progress and P2b stays pending.

Lane feat/main-verdict-offline-decision-20261221

Reverse: Revert this timestamp and validation-stage correction while keeping re-dispatch inactive and the offline decision under review.

### Stage the offline missing-main-verdict decision without activation, 2026-12-21

This bounded slice 4 change consumes existing certainty mainRows and explicit complete Check run evidence. It proposes only the newest eligible cancelled non-docs main push, preserving event SHA separately from referenced heavy workflow identities. Missing, partial, stale, duplicate, changed or busy evidence fails closed. The explicit kill switch, freshness bound, per-SHA attempt ceiling and prior-claim input are mandatory. No workflow, command registration, scheduler, rerun endpoint or live configuration is changed. The approved cap-five admission remains the basis (2026-11-29-raise-heavy-fleet-cap); the 70/83 read does not complete slice 4. Independent review, exclusive claim and immediate live revalidation, bounded read-only capture integration, subsequent separately authorized activation and the post-deployment seven-day scorecard remain open gates. P1 remains in progress and P2b remains pending. A pure offline decision cannot close the race after its final snapshot; callers must not treat Proposed as write authorization.

Lane feat/main-verdict-offline-decision-20261221

Reverse: Revert the isolated decision module, its facade export, fixtures and this checkpoint; no live state changes.

<!-- beep:decisions:end -->
