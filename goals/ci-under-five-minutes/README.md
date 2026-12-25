# CI Under Five Minutes

## Status

Lifecycle: `active`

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
4. [`decisions/`](./decisions/) - the operator's rulings, D1 to D12.
5. [`research/measurements-2026-12-24.md`](./research/measurements-2026-12-24.md) - job times, causes and how they were measured.
6. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.

## Current Phase

P1. Next is step 2, the package patch that slows setup on every heavy-pool job.

## Latest Evidence

The 2026-12-24 measurements. No job has changed yet.

## Notes

- This packet supersedes
  [`ci-lane-economics`](https://github.com/beep-effect/beep-effect/blob/b72b7e5fbe34974e13eca0bcbf0c55b51a0d1033/goals/ci-lane-economics/README.md),
  which is now in git history only.
- It is deleted when it is done, so great-deletion's end state still holds.
