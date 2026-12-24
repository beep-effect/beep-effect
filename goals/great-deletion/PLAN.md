# Great Deletion Plan

## Status

Status: `in-progress`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P1 Prepare | in-progress | Make deletion safe. | Fork sync paused with its packages marked owned; recovery tag exists; the desktop check is out of the ruleset; the Storybook deployment is gone; both research timers are off. |
| P2 Bulk files | in-progress | Delete finished packets and generated ledgers. | Live inputs moved; only surviving packets and templates remain; the dead ledgers and their writers are gone. |
| P3 Easy code | pending | Apps, labs, scratchpad, every unreached package, Nix, Changesets and the root essays. | Each is gone with its registrations, docs and CI rows. |
| P4 Database packages | pending | Party, ontology, architecture-lab, tables, db-admin and effect-drizzle in one wave. | No Postgres table package remains; stored names and IRIs are unchanged. |
| P5 Legal engines | pending | Citation engine, claim checker and claims batch. | Their drivers and capability packages go with them; archive search still works. |
| P6 CLI first cut | pending | Dead command groups, AI metrics, memory store. | Groups and their packages are gone; Phoenix is shut down with its data kept. |
| P7 CLI core | pending | Replace the core with a much smaller one. | Publish, check and merge run on the replacement; every ledger left under standards is deleted or moved to a ledgers folder. |
| P8 Parsers | pending | Replace in-house parsers with libraries. | Golden fingerprint digests still match. |
| P9 New layout | pending | Move survivors to `kernel`, `matters`, `intake`, `patents`; replace Biome with oxlint and oxfmt. | Short rule files under docs and one architecture document describe the new shape; the standards folder is gone. |
| P10 Close | pending | Reflection, measurements, closeout. | `goals completion refresh` prints verified. |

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
- Docket intake is running, or the operator has decided it stays off, before
  P5 touches law-practice.
- The CLI shrinks before the parsers. It is their main user.

## Live Inputs To Move In P2

These packet files are read by code, tests or baselines. Move or inline each
before its packet goes. `packages/tooling/tool/cli/src/commands/Ci/CiOperational.schemas.ts`
holds the central list.

| Packet | What reads it |
| --- | --- |
| route-soundness-repair, authority-context | cache baseline review records; they go with the baseline |
| turborepo-task-qualification | `standards/cache-qualification.json` |
| citation-extraction-engine | eyecite and law-practice server tests; stays until P5 |
| legal-ontology-landscape | the foundation ontology manifest test |
| turborepo-quality-cache, turborepo-quality-cache-adoption | cache conformance and pilot inputs |
| time-to-certainty, speed-loop, verification-route | repo CLI gate order, runner-security and route-classifier tests |
| schema-opaque-default | fallow configuration and the schema-first inventory |
| skillopt-training-pilot, jsdoc-worker-eval | default paths of the agent-effectiveness command |
| packet-archive-and-alpha-harvest | the harvest ledger command |

## Known Traps

- `beep delete-package` removes one leaf at a time and refuses `--cascade`.
  Clear hard-coded package paths in CLI tables and fixtures first.
- `delete-package` removes the tree before its writers run. Start from a green
  `main` and commit per group.
- Root `package.json`, `turbo.json`, `Quality/Tasks.ts` and
  `TurboConfigProof.ts` name the scratchpad. Change them in the same PR.
- Five files in shared domain extend effect-drizzle base classes. After P5, delete
  what has no user left and rewrite the rest before P4.
- `runtime-env` has six surviving users. Trim it instead of deleting it.
- The review hub imports the docket-intake module for one date function.
- The desktop extension cannot ship an update until its bundle is rebuilt at
  format 5 (issue 3555).
- `Lint/ModelFirst.ts` and `ModelFirstTemplates.ts` encode the old package
  shape. Change them first in P9.

## Closeout Checklist

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` and `ops/manifest.json`, then run
   `bun run beep goals set-status great-deletion completed-retained` once the
   final PR is open. After the merge,
   `bun run beep goals completion refresh --slug great-deletion` must print
   verified.

## Verification Commands

```sh
test "$(wc -m < goals/great-deletion/GOAL.md)" -le 4000
jq . goals/great-deletion/ops/manifest.json
git diff --check -- goals/great-deletion
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug great-deletion`; add a `kind: checkpoint` file there, never edit this block._

### P1 is nearly done and P2 has started, 2026-12-24

The packet merged as pull request 3837. The recovery tag pre-great-deletion-2026-12-24 is on the remote and points at the commit before the first deletion. The private repository refuses to merge this one until a test merge passes. Both research timers are off.

Still open in P1: the ruleset change for the desktop check and the Storybook teardown. One pull request carries both.

P2 runs in three lanes at once: the cache qualification ledger, the generated catalogs, and the code that reads files out of packets. The packets themselves go after those three merge. A rehearsal in a throwaway clone removed 423 packet folders and 20,510 files, and the goals doctor found no blockers.

Reverse: None needed, this records state

<!-- beep:decisions:end -->
