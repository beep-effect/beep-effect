# Yeet Async Merge and Native Stacks

## Status

Lifecycle: `completed-retained`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Merge through GitHub's async endpoint with an explicit bypass, keep proof across rewrites that change nothing, and support two-layer native stacks.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/yeet-async-merge-and-stacks/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Pilot outcome

The [decision](./decisions/2026-12-21-stop-routine-stacks.md) ends routine
native stacking. Two stacks qualified in fourteen days against a minimum of
four. Both landed one layer at a time. Async merge and proof reuse for
unchanged rewrites remain in use.

Fold dependent changes into their open parent or publish them on `main`
after the parent lands. The existing stack tools remain available for
recovery.

## Latest Evidence

- Slice A: [`history/2026-11-10-slice-a-blocked-hold.md`](./history/2026-11-10-slice-a-blocked-hold.md)
  (a blocked PR holds with GitHub's sentence) and
  [`history/2026-11-13-slice-a-closed.md`](./history/2026-11-13-slice-a-closed.md)
  (merges observed on the async path; legacy call deleted).
- Slice B: the 2026-11-12 decisions under [`decisions/`](./decisions/),
  merged in #3130.
- Slice C: [`history/2026-11-13-slice-c-stack-landed.md`](./history/2026-11-13-slice-c-stack-landed.md)
  (stack #3190: #3188 and #3189 published, readied without a push, merged
  from the top in one push and retired through Yeet) and the P0 probes in
  [`research/stack-p0-probes-2026-11.md`](./research/stack-p0-probes-2026-11.md).
- The [slice D census](./research/stack-pilot-2026-11.md) covers the full
  pilot, #3450 and #3517, and the separate #3244 probe. The observed
  trunk moves left the retargeted heads intact.
- The [closeout reflection](./history/reflections/2026-12-21-codex.md)
  covers collecting evidence during a trial.
- The evidence this goal starts from is the stack test record,
  [`explorations/stacked-pr-adoption/research/stack-test-2026-11.md`](../../explorations/stacked-pr-adoption/research/stack-test-2026-11.md).

## Notes

- Graduated 2026-11-10 from `explorations/stacked-pr-adoption`. Its
  `BRIEF.md` calls the slices P0 to P3.
- The two-week clock ran from November 13 through November 26, 2026.
- `explorations/github-merge-queue` reuses slice A's client; it does not
  wait on this goal's later slices.
