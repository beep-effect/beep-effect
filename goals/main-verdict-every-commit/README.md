# Main Verdict Every Commit

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Deliver the prerequisites for a per-commit main verdict and raise the interim verdict rate without regressing
pull-request latency: forbid agent cancels of main runs, land a throughput layout for main push runs with a
published merge-timestamp replay, and re-dispatch missing verdicts. The per-commit verdict itself arrives as the
merge-group run under the gated `merge-queue-activation` candidate (operator ruling `verdict-placement`, D28).

Goal 3 of 6 from [`explorations/ten-minute-certainty`](../../explorations/ten-minute-certainty/README.md);
requires [`certainty-scorecard`](../certainty-scorecard/README.md) (`ci/certainty-scorecard`) for its numbers,
provides `ci/main-verdict`: the landed throughput layout, which `merge-queue-activation` waits on; the published
merge-timestamp replay (D28); and the interim main verdict rate after the layout and re-dispatch.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/main-verdict-every-commit/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Current Phase

P1 Implement is in progress after the operator raised the heavy cap to 5 on 2026-11-29 and the cap-five replay
passed the slice 4 re-dispatch gate. Implementing re-dispatch is next. P0 completed 2026-11-13. Slice 1 (cancel
ban) merged 2026-11-10. Slice 2 (`beep ci main-replay`, #3667) and slice 3 (throughput layout, #3669) merged
2026-11-29.

## Latest Evidence

- 2026-12-13: 70 of 83 non-docs main commits had a verdict (84.34%). The residual to 95% is 10.66 percentage points (9 additional verdicts at this denominator) and belongs to merge-queue-activation. The scheduled P2 layout reads are complete. P2b is pending until slice 4 deploys and its seven-day production read is recorded. [Fourteen-day read](./history/2026-12-13-14-day-verdict-read.md) and [reflection](./history/reflections/2026-12-13-codex.md).

- 2026-11-29: the operator approved cap 5 and the CI goals driver applied it live. At cap 5 and a 7-minute
  boot, the replay projects 85 of 192 main verdicts in the current layout and 129 of 192 with re-dispatch,
  which adds 3.41 offered heavy job-hours per day. The cap-2 comparison returned 13 of 192 in both scenarios.
  [Ruling and replay evidence](./decisions/2026-11-29-raise-heavy-fleet-cap.md).
- 2026-11-29: re-dispatch gate refused at cap 2,
  [`history/2026-11-29-redispatch-admission.md`](./history/2026-11-29-redispatch-admission.md). At the fit and its
  four neighbours, the worst PR first-wave pickup p95 delta is +0.31 min and the worst heavy-wait p95 delta is
  +0.85 min. At the cap-2 pair with a 6-minute boot, offered heavy demand rises from 18.41 to 18.69 job-hours a
  day, which fails decision `cap-two-pair-reads-heavy-demand`. At the fitted capacity, re-dispatch would lift
  main verdicts from 85 to 129 of 192, for 3.4 more heavy job-hours a day.
- 2026-11-29: throughput layout gate,
  [`history/2026-11-29-throughput-layout.md`](./history/2026-11-29-throughput-layout.md). The census matches
  the full profile. The worst leg projection is 944 s (budget 960 s, timeout 1200 s), and the worst measured
  same-run sum is 1073 s. The worst replay paired delta is +0.70 min across the fit, its four neighbours and the
  cap-2 pair. Heavy slot-hours per day are unchanged (23.3 at the fit, 16.2 at cap 2), and so are main verdicts
  (85 of 192), because the heavy pool binds.
- 2026-11-29: merge-timestamp replay of 2026-11-21..27,
  [`history/2026-11-29-merge-timestamp-replay.md`](./history/2026-11-29-merge-timestamp-replay.md). The current
  layout fits at an effective heavy capacity of 5 with a 7-minute boot. Calibration error: first-wave pickup p95
  +1.53 min, heavy wait p50 −1 min and p95 −4.5 min, main verdict rate −8.3 pts. At the policy cap of 2 the
  week's heavy demand does not fit: heavy wait p95 reaches 1575 min and the verdict rate drops to 6.8%. The
  measured week ran at a 52.6% main verdict rate (101 of 192).
- 2026-11-13: P0 facts. Decision `scorecard-field-census`: `CiCertaintyMainStat` and `CiCertaintyMainRow` carry
  the main verdict rate; pickup p95, heavy-wait p95, jobs per run, the cancel actor and the heavy identity per
  verdict are missing (`CI_CERTAINTY_NOT_COVERED`). Decision `rerun-api-cancelled-push-runs`: the re-run
  endpoint documents no conclusion restriction; whether a re-run re-enters the shared main group is
  undocumented, so re-dispatch stays idle-only. History note `2026-11-13-pre-ban-main-verdict-rate`: the
  2026-11-03..10 main verdict rate is 24.7% (70 of 283 non-docs commits; 213 cancelled), read after #3168 made
  the main listing read first; the earlier read was refused before that fix.
- 2026-11-13: two measured days of Check runs filed as
  [`research/2026-11-13-check-run-queue-day-measure.md`](./research/2026-11-13-check-run-queue-day-measure.md)
  (decision `check-run-queue-measurements`): hosted peak 60 on all three days, 70 hosted jobs and 44 test
  shards per full run, main pushes cancelled 14 of 20 and 11 of 20, almost all before their first job.
- 2026-11-12: #3140 enforces the ban in `yeet gh checks cancel-queued` and the merge gate (checkpoint
  `cancel-guard-in-commands`).
- 2026-11-10: slice 1 (#3111) adds the ban to the AGENTS.md Inherited-reds bullet and the orchestrate skill's
  Red check and Queue starved rows; its start date anchors the before/after verdict reads and the first
  zero-agent-cancel window (checkpoint `cancel-ban-start-anchor`).

## Notes

- Slice 1 landed 2026-11-10: no agent cancels a `refs/heads/main` run, queued or running. As of 2026-11-13 the
  scorecard lacked PR first-wave pickup p95, heavy-wait p95, per-run job counts and the main cancel actor
  (decision `scorecard-field-census`); it reports them now, and slice 2 (the replay) is released (decision
  `replay-stop-condition-lifted`). Slices 3 and 4 are admitted by paired replay deltas (decision
  `replay-gate-reads-paired-delta`).
- HOST-01 a (the cancel ban) and b (the throughput layout: a push runs 27 legs) have landed. HOST-01 c
  (re-dispatch) passed replay admission at cap 5 and awaits implementation. The top-level `concurrency` block
  of `.github/workflows/check.yml` groups main pushes per ref.
- Order: cancel ban, then (with scorecard numbers) the merge-timestamp replay and the main throughput layout,
  then re-dispatch. No per-SHA concurrency groups here: that stage moved to `merge-queue-activation` in
  [`explorations/github-merge-queue`](../../explorations/github-merge-queue/README.md) (decision
  `per-sha-verdict-handed-to-merge-queue`). The 95% bar's remaining gap is recorded as that candidate's.
- Every workflow slice touches `.github/workflows/`: the orchestrator's App token cannot merge it, so the owner
  merges with the workflow-scoped user token pinned to the head SHA, and each slice names its revert.
