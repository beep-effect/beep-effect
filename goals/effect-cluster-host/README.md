# Effect Cluster Host

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Make Effect Cluster on Postgres a host the monorepo can run a slice on: Alchemy beta.88, the library fixes as root patches, the conformance suite as a package, a local swarm recipe.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/effect-cluster-host/GOAL.md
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

P0 source comparison complete. P1 initial routing patch in verification; strict shard fencing, conformance, swarm proof and descriptors remain.

## Latest Evidence

See [upstream comparison](./research/UPSTREAM-COMPARISON.md) and the
[reversible patch ledger](./research/PATCH-LEDGER.md). Beta.88 already fixes the
lease retry, commit version/held check and undefined-argument encoding. The first
patch addresses the remaining runner background routing gap only.

## Notes

Graduated 2026-11-17 from `explorations/model-first-slices` with `model-first-standard` and `authority-context` (D66). It runs
beside the standard goal and shares no file with it. Upstream state on 2026-11-18: no release since
beta.87; four comments and two issues posted; the pull request for upstream issue 3490 is held.
