# Great Deletion

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Cut the repository down to what one law practice's back office runs, so checks
are faster and agents work in a smaller tree.

## Launch

```text
/goal follow the instructions in goals/great-deletion/GOAL.md, or stop when the only work left is a step the packet names as Benjamin's
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - what goes, what stays, and why.
3. [`PLAN.md`](./PLAN.md) - the nine steps, their order and known traps.
4. [`decisions/`](./decisions/) - the operator's rulings of 2026-12-24.
5. [`research/SOURCES.md`](./research/SOURCES.md) - how the facts were gathered.
6. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.

## Current Phase

P6 CLI first cut, then the last step of P5 Legal engines. P1 to P4 are complete.

## Latest Evidence

The recovery tag holds 43,464 tracked files. After P4 about 13,400 remain. The
merged pull requests are listed in the latest checkpoint in
[`PLAN.md`](./PLAN.md#checkpoints).

The table is the plan from the first survey, made by static analysis before any
deletion. It is not a measurement.

| Step | Workspaces removed | TypeScript lines removed | Workspaces left | Lines left |
| --- | ---: | ---: | ---: | ---: |
| At the start | | | 235 | 3,468,548 |
| Named by the operator | 45 | 473,312 | 190 | 2,995,236 |
| Nothing reaches it | 62 | 346,582 | 128 | 2,648,654 |
| Removable after a refactor | 25 | 290,220 | 103 | 2,358,434 |
| Follows from the product rulings | 17 | 96,216 | 86 | 2,262,218 |

The repo CLI is 1.02M of the lines that remain, which is why it gets its own phase.

## Notes

- The tag `pre-great-deletion-2026-12-24` points at `b72b7e5fbe3`, before the
  first deletion. Every deleted file also stays reachable through `main`'s history.
- Deleting packets shrinks checkouts, search and agent context. It does not
  shrink the Git object store.
