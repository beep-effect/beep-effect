# CI Under Five Minutes

## Status

Lifecycle: `completed-retained`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Every CI job finishes in under five minutes of runner time, without weakening a check.

## Launch

```text
/goal follow the instructions in goals/ci-under-five-minutes/GOAL.md, or stop when the only work left is a step the packet names as Benjamin's
```

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - target, limits and acceptance.
3. [`PLAN.md`](./PLAN.md) - the eleven steps and their status.
4. [`decisions/`](./decisions/) - the operator's rulings D1 to D12 and later decisions. Each file says whose
   choice it is.
5. [`research/measurements-2026-12-24.md`](./research/measurements-2026-12-24.md) - job times, causes and how they were measured.
6. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.

## Current Phase

Closed with #3980. The target is met and the runs on `main` are counted. After the merge,
`goals completion refresh` must print verified, and then this folder is deleted.

## Latest Evidence

- **Main:** 26 consecutive full runs of Check, from
  [51863756579](https://github.com/beep-effect/beep-effect/actions/runs/51863756579) (#3945, 2026-12-25) to
  [51911497397](https://github.com/beep-effect/beep-effect/actions/runs/51911497397) (#3976, 2026-12-26). All
  1,297 green first-attempt jobs finished in under 5:00. The slowest was Property Laws (drivers-tooling) at 4:49; every
  other job stayed under 3:30. Two of the runs had red jobs. The decision
  [The count starts with the main run of #3945](./decisions/2026-12-26-the-count-starts-with-the-main-run-of-3945.md)
  names them, and says why these runs count although some jobs changed in between.
- **Nightly, deploy and release workflows:** read on 2026-12-26 at 14:06 UTC, over the latest three runs of every
  workflow in which a job ran. No green first-attempt job took over 5:00. The slowest nightly job took 4:25 (Certainty
  Nightly), the slowest deploy job 4:32 (Deploy CI runners, on 2026-12-16) and the slowest release job 0:44 (Beep CI
  Binary). One of the three Deploy CI runners runs failed, after 1:36. Property Laws Nightly was started by hand once
  more ([51951426249](https://github.com/beep-effect/beep-effect/actions/runs/51951426249)), so
  that all three of its runs come after its split. Its slowest job took 3:41.
- **CI Job Budget:** has run twice, for under three minutes each, and was red both times. The run of 2026-12-26
  ([51959031446](https://github.com/beep-effect/beep-effect/actions/runs/51959031446)) names four
  jobs, all with times from before the splits: the single nightly Property Laws job and the three bundled repo CLI
  jobs on `main`. It turns green when those runs leave its window, about 2026-12-29.

## Notes

- This packet supersedes
  [`ci-lane-economics`](https://github.com/beep-effect/beep-effect/blob/b72b7e5fbe34974e13eca0bcbf0c55b51a0d1033/goals/ci-lane-economics/README.md),
  which is now in git history only.
- It is deleted when it is done, so great-deletion's end state still holds.
