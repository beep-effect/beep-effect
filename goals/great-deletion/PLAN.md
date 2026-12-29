# Great Deletion Plan

## Status

The first lines of `SPEC.md` hold the goal's status.

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P1 Prepare | complete | Make deletion safe. | Fork sync paused with its packages marked owned; recovery tag exists; the desktop check is out of the ruleset; the Storybook deployment is gone; both research timers are off. |
| P2 Bulk files | complete | Delete finished packets and generated ledgers. | Live inputs moved; only surviving packets and templates remain; the dead ledgers and their writers are gone. |
| P3 Easy code | complete | Apps, labs, scratchpad, every unreached package, Nix, Changesets and the root essays. | Each is gone with its registrations, docs and CI rows. |
| P4 Database packages | complete | Party, ontology, architecture-lab, tables, db-admin and effect-drizzle in one wave. | No Postgres table package remains; stored names and IRIs are unchanged. |
| P5 Legal engines | complete | Citation engine, claim checker and claims batch. | Their drivers and capability packages go with them; archive search still works. |
| P6 CLI first cut | complete | Dead command groups, AI metrics, memory store. | Groups and their packages are gone; Phoenix is shut down with its data kept. |
| P7 CLI core | in-progress | Replace the core with a much smaller one. | Publish, check and merge run on the replacement; its new code imports no in-house parser; every ledger left under standards is deleted or moved to a ledgers folder. |
| P8 Parsers | in-progress | Replace in-house parsers with Effect's modules and libraries, and delete `@beep/md`. | Results match on every tracked file, range and glob pattern, or the difference is written down; all 14 golden fingerprint digests still match; only the fingerprint code is left, and the part of npm-spec that is ruled to stay, if any. |
| P9 New layout | in-progress | Delete unused security and telemetry code, fold small packages, write the new layout down; replace Biome with oxlint and oxfmt. The law code is not moved. | Short rule files under docs and one architecture document describe the new shape; the standards folder is gone. |
| P10 Close | pending | Measurements, last boxes, `status: done`. | `bun run beep goals done great-deletion` passes. |

## Order Rules

- The private fork restores any path its prune file lists as owned. That list
  is updated before the first package deletion reaches it.
- The desktop check leaves the ruleset before its job leaves the workflow.
  Otherwise every PR waits for a check that never reports.
- The Nix Shell check leaves the ruleset the same way before the flake goes.
- The Storybook stack is destroyed while the code that describes it still
  exists.
- The essays are in the private repository, marked there as its own, before they
  are deleted here.
- The research timers stop before their command is deleted.
- Generated ledgers go before packages. Every package deletion rewrites them
  otherwise.
- Docket intake stays off by ruling, so P5 does not wait for it.
- The CLI shrinks before the parsers. It is their main user. Code newly written
  in P7 does not import them.

## Known Traps

- `beep delete-package` removes one leaf at a time and refuses `--cascade`.
  Clear hard-coded package paths in CLI tables and fixtures first.
- `delete-package` removes the tree before its writers run. Start from a green
  `main` and commit per group.
- `runtime-env` has six surviving users. Trim it instead of deleting it.
- The review hub imports the docket-intake module for one date function.
- The desktop extension cannot ship an update until its bundle is rebuilt at
  format 5 (issue 3555).

## Closeout Checklist

The final PR sets `status: done` in `SPEC.md`, ticks its boxes and updates the phases
above. After the merge, `bun run beep goals done great-deletion` must pass.

## Verification Commands

```sh
test "$(wc -m < goals/great-deletion/GOAL.md)" -le 4000
git diff --check -- goals/great-deletion
```

## Checkpoints

Each checkpoint is one file in [`decisions/`](./decisions/), marked `kind: checkpoint`.
