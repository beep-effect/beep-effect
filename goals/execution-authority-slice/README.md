# Execution Authority Slice

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Give agent execution authority its own slice, then link each ontology Session
change to the decision that authorized it. Graduated from
[`explorations/execution-authority-home`](../../explorations/execution-authority-home/README.md).

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/execution-authority-slice/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - execution plan and closeout checks.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Current Phase

The slice move shipped in #2853. Governed proposals and repairs now record the decision that
authorized them. The package checks cover six packages, and the focused runtime suites cover
72 tests across ten files.

## Latest Evidence

[Durability follow-up](./research/durable-evidence.md) addresses the post-merge #3780 audit
findings: evidence-first publication, immutable mutation identities, and package-owned coverage.

[`research/p2-link-evidence.md`](./research/p2-link-evidence.md): the real desktop MCP/PGlite
probe resolves a removal, an addition and a verified repair to the allowed ledger row for
each call. Caller-supplied attribution is discarded. Legacy journal entries remain readable.

[`research/p1-move-evidence.md`](./research/p1-move-evidence.md): pre-move and post-move
observable-state recordings are identical once the declared prefix rename is mapped. A seeded
PGlite ledger migrates forward with its chain verifying, and the down-migration restores the
old names.

## Notes

- The proposal page that settled the design:
  https://claude.ai/artifact/44aEsMW1rTg1B7iRABvnRM (private to the operator).
- The direction of the epistemic slice remains a separate decision under the non-goals in
  [`SPEC.md`](./SPEC.md).
