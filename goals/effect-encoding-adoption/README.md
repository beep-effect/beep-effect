# Effect encoding adoption

## Status

Lifecycle: `completed-retained`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Replace hand-written and third-party format code in production source with effect/encoding modules or the owning @beep format package

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/effect-encoding-adoption/GOAL.md, or stop when the only work left is a step the packet names as Benjamin's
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

All phases complete. The final PR is #3704 (lane C).

## Latest Evidence

2026-11-29: census and engine comparison in `research/`; ten operator rulings in `decisions/`.
Lanes A, B and C started the same day.
2026-11-30: lanes merged as #3696 and #3704 (C, NDJSON and journals), #3700 (A, owned formats and small encodings) and #3701 (B, archives and XML). The SPEC verification matrix passes on the merged tree; the three files that still import a removed library are named in lane B decisions.

## Notes

Lanes branch from `main` and open one PR each; at most three PRs are open at once.
