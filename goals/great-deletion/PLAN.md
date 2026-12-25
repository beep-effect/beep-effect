# Great Deletion Plan

## Status

Status: `in-progress`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P1 Prepare | complete | Make deletion safe. | Fork sync paused with its packages marked owned; recovery tag exists; the desktop check is out of the ruleset; the Storybook deployment is gone; both research timers are off. |
| P2 Bulk files | complete | Delete finished packets and generated ledgers. | Live inputs moved; only surviving packets and templates remain; the dead ledgers and their writers are gone. |
| P3 Easy code | complete | Apps, labs, scratchpad, every unreached package, Nix, Changesets and the root essays. | Each is gone with its registrations, docs and CI rows. |
| P4 Database packages | complete | Party, ontology, architecture-lab, tables, db-admin and effect-drizzle in one wave. | No Postgres table package remains; stored names and IRIs are unchanged. |
| P5 Legal engines | in-progress | Citation engine, claim checker and claims batch. | Their drivers and capability packages go with them; archive search still works. |
| P6 CLI first cut | in-progress | Dead command groups, AI metrics, memory store. | Groups and their packages are gone; Phoenix is shut down with its data kept. |
| P7 CLI core | pending | Replace the core with a much smaller one. | Publish, check and merge run on the replacement; its new code imports no in-house parser; every ledger left under standards is deleted or moved to a ledgers folder. |
| P8 Parsers | pending | Replace in-house parsers with Effect's modules and libraries, and delete `@beep/md`. | Results match on every tracked file, range and glob pattern, or the difference is written down; all 14 golden fingerprint digests still match; only the fingerprint code is left, and the part of npm-spec that is ruled to stay, if any. |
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

### The bulk files are gone and two code phases have started, 2026-12-24

P1 is complete. The desktop check left the ruleset, the Storybook deployment is
destroyed and both research timers are off (pull request 3839).

P2 ends with the pull request that carries this note. Before it, 3841 deleted the
cache qualification ledger, 3842 moved the files that code read out of packets
and 3847 deleted the generated catalogs. This one deletes the packets. The tree
went from 43,464 tracked files at the recovery tag to about 17,400.

P3 is half done. Pull request 3857 deleted the scratchpad, the six labs, todox,
Storybook, the Nix shell and Changesets. The desktop app and the packages that
nothing reaches come next.

P5 is half done. The citation engine, the claim checker and the claims batch are
gone. Mail tagging, the contacts app, the gateway, setup and the merged practice
service follow.

The dead command groups of P6 are prepared on a branch and land after P3.

Reverse: None needed, this records state

### Mail tagging and the first command groups are gone, 2026-12-24

P6 starts with the pull request that carries this note. The one before it, still in
P5, deleted mail tagging, the gateway and the setup app with the packages that only
they used.

This one deletes five command groups: kb, harness-ledger, agent-effectiveness,
ai-metrics and history. The metrics pipeline, the memory store and three other
packages go with them. Phoenix was shut down earlier and its stored data stays on
disk.

P5 keeps one step: the merged practice service. P6 keeps three: the corpus restore
tool moves into its own package, then the research, files, image, corpus and QA
commands go, and the CI and cache machinery that decides nothing goes.

The corpus restore tool and the database packages (P4) come next. Both are prepared
on branches.

Reverse: None needed, this records state

### P1 is nearly done and P2 has started, 2026-12-24

The packet merged as pull request 3837. The recovery tag pre-great-deletion-2026-12-24 is on the remote and points at the commit before the first deletion. The private repository refuses to merge this one until a test merge passes. Both research timers are off.

Still open in P1: the ruleset change for the desktop check and the Storybook teardown. One pull request carries both.

P2 runs in three lanes at once: the cache qualification ledger, the generated catalogs, and the code that reads files out of packets. The packets themselves go after those three merge. A rehearsal in a throwaway clone removed 423 packet folders and 20,510 files, and the goals doctor found no blockers.

Reverse: None needed, this records state

### The database layer is gone, 2026-12-24

P4 is one pull request, the one that carries this note. It deletes 41 workspaces:
the architecture-lab proof app and its seven packages, the agents, documents,
epistemic, execution-authority, ontology, party and workspace families, every
Postgres table package, the database admin package and the in-house Drizzle layer.

No kept app used one of those tables. The lane wrote no migration and connected to
no database. Whether a hosted Postgres still holds rows was not checked.

The command that generated packages in the old shape goes too, with the checks that
enforced it. A new package comes from `beep create-package`.

Two things stay with a reason. Shared domain keeps the id schemas its users import,
and the claim lifecycle by ruling. The Practice KG keeps its own PGlite and DuckDB
files, and every stored name it reads or writes is unchanged.

The repository goes from about 15,040 tracked files to about 13,370, and from 153
workspaces to 112.

Next in order: the corpus restore tool, the CI and cache machinery that decides
nothing (both P6), then the merged practice service (P5). The restore tool is
prepared on a branch.

Reverse: None needed, this records state

### The easy code is gone, 2026-12-24

P3 ends with the pull request that carries this note. Before it, 3857 deleted the
scratchpad, the six labs, todox, Storybook, the Nix shell and Changesets, and 3891
removed what those left behind. This one deletes the desktop app, the document
identification app, the contacts app and every package that only they or nothing
reached: 37 workspaces in all.

Three groups of unused code stay on purpose. The four named exceptions wait for the
decisions that own them. The architecture-lab proof app and the architecture-lab,
ontology and party packages go with the database packages in P4. The metrics drivers
go with the command groups of P6.

Next in order: mail tagging (P5), the dead command groups (P6), then the database
packages (P4). All three are prepared on branches.

Reverse: None needed, this records state

### How the parser phase runs, 2026-12-25

P8 has not started. Seven rulings of this date settle what replaces the parsers,
and `research/SOURCES.md` holds the figures behind them. The order of work:

1. List the parser users that P7 left. Delete each parser package that has none.
2. Split the fingerprint code from the JSONC parser. All 14 golden digests stay
   the same.
3. Move the readers to Effect: JSONC, TOML, SemVer, glob, then YAML. Keep the
   final newline when cutting frontmatter out of a file. Write down the glob
   differences for patterns that start with `!` or `./`.
4. Move the editors to `jsonc-parser` and `yaml`. Edit YAML by position. Never let
   the library write the whole file again, because that changes other lines.
5. Move the Markdown readers to the mdast packages. Then delete `@beep/md` and
   `@beep/markdown`.
6. Settle npm-spec. Then delete the old packages with their fixture suites.

`jsonc-parser` gave the in-house bytes for every edit of our commands that was
replayed. Pass it the file's own indentation. `DeletePackage` must write the
shortened `workspaces` list instead of deleting an item, because version 3.3.1
can break a one-line list when its last item goes.

Reverse: Replace this order with a new checkpoint before P8 starts

### The first command cut is done and the core phase has started, 2026-12-25

P5 and P6 are complete. The last pull requests were #3916 (corpus restore tool),
#3925 (CI research commands), #3926 (one practice service) and #3930 (research,
files, image, corpus and QA commands). Two things of P5 stay open on the host: the
move of the running units to the new service, and docket intake, which stays off.

The repository went from 43,464 tracked files to about 12,570.

P7 has started. Its order of work:

1. Move the shared parts out of the command groups that go later. Moves only.
2. Delete what nothing reaches, then the checkers and ledgers that cost a change in
   every pull request.
3. Build the one required check, and beside it the small new commands for publishing
   and merging.
4. Switch the callers, then delete the old publishing core and the GitHub ledger.
5. Replace the laws and the knowledge checks, move CI under the one check, shrink
   the goal and session commands, move the machine tools out.

A check leaves a job only in the pull request where another job already runs it
before merge, and that pull request names both.

Reverse: None needed, this records state

### The restore tool stands alone, 2026-12-25

The corpus restore tool has its own package, `packages/tooling/tool/corpus-restore`,
with its command, its tests and its decision. The paused corpus goal needs it to
bring files back, so it left the Corpus command group before that group goes. The
move changed no restore rule. Its proof uses made-up files only; no restore ran on
real data.

The review of the move found faults the old command had too. A launch now refuses a
second launch that races it, a relative path to a restore engine is refused, and the
command drains its output before it exits.

Next in order: the CI and cache machinery that decides nothing, then the research,
files, image, corpus and QA command groups, then the one practice service.

Reverse: None needed, this records state

<!-- beep:decisions:end -->
