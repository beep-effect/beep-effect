# Authority Context

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Build authority as the first four-package slice: Invocation and grant-check language, grants, narrowing delegation, accountability, admission and re-admission, on Effect Cluster.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/authority-context/GOAL.md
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

P1 Implement — the kernel step is implemented and locally verified. Contract/model,
host, consumer proof inventory and cluster steps remain open.

## Latest Evidence

- 134 package tests passed across 10 files, including 12 authority stories.
- 24 pure documentation examples marked; scoped doctest verification passed.
- Full `quality package-verify @beep/shared-domain` passed lint, audit and docgen.
- See the generated [kernel checkpoint](./PLAN.md#checkpoints) and the
  [implementation decision](./decisions/2026-12-21-kernel-current-identities.md).
- Worker final-check runs on the committed head; publication and hosted-only
  verification remain with the parent.

## Notes

Graduated 2026-11-17 from `explorations/model-first-slices` with `model-first-standard` and `effect-cluster-host` (D66). It
requires the scaffolder from the first and the host from the second; its in-memory work may begin
on the doctrine pull request alone. `goals/execution-authority-slice` is active on the existing
grant slice and is not touched here (D64).
