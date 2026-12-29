---
status: done
---

# Great Deletion Spec

## Objective

`main` holds only code, docs and goals that the law practice's back office runs
or that the two public sites and the remaining tooling need. Hosted CI and
local checks get faster because there is less to check, not because a gate was
weakened.

"The back office" means Outlook, Box and Claude as the surfaces, one always-on
practice service, and one Claude Desktop extension. There is no workbench app.

## What Goes

Paths below are written as plain text because they stop existing.

**Apps.** architecture-lab-proof, all six labs (api-docs, ciops, lane-cockpit,
lejeune-bolt-workbench, semantica, trustgraph-workbench), professional-desktop,
todox, storybook, practice-identify, practice-m365-contacts,
practice-mail-tagging, practice-gateway, practice-setup.

**Products.** architecture-lab, party, ontology, ecosystem, agents, documents,
workspace, execution-authority, epistemic, db-admin and every tables package.

**Everything nothing reaches.** A package with no surviving importer goes,
unless it is proven to run somewhere today.

**Legal engines.** The citation engine and extractor, the claim checker and the
office-action claims batch.

**Scratchpad.** The whole workspace, after its upstream patches are saved.

**CLI, first cut.** Kb, AIMetrics, AgentEffectiveness, HarnessLedger, History,
SyncDataToTs, Architecture, Labs, Research, Files, Image, Corpus, Qa. The corpus
restore tool moves out first and stays.

**Parsers.** The in-house YAML, Markdown, TOML, JSONC, glob, semver and npm-spec
packages, and `@beep/md`. The fingerprint code in `@beep/jsonc` goes last,
if a search of code and stored formats finds no use. All of npm-spec goes.

**Packets.** Every finished goal and exploration, every stub, and every open
goal except the five named in the ruling on open goals.

**Ledgers.** The generated cache baseline, schema catalog, instrumentation
catalog, cache conformance and qualification records, and agent output census.

**Standards folder.** All of it by the end. Rules worth keeping become short
files under docs, and a ledger that a live gate still reads moves to a ledgers
folder.

## What Stays

- Apps: beep-effect-web, oip-web, docket-intake and practice-review-hub (merged
  into one practice service), practice-kg-mcp, and the five skill files of
  practice-claude-mod.
- Law practice: docketing, matter knowledge graph, archive search, mail outbox.
- `beep drawings` with the one Qa module it uses, `beep-mode`,
  `grok-bot-automation`.
- Infra that inventory-import also uses: the CI runner fleet and the Turbo
  cache worker. Never delete these without a hand-over.

## Non-Goals

- Weakening a gate to make a deletion pass.
- Deleting data. Metrics volumes, local metrics files, the corpus and its
  backups are outside this goal.
- Retiring the todox Vercel project. That is the operator's.
- Shrinking the Git object store.

## Source Hierarchy

1. The operator's rulings in [`decisions/`](./decisions/).
2. `AGENTS.md`, `CLAUDE.md`, and required skills.
3. Governing architecture and package standards, until step 9 replaces them.
4. This `SPEC.md`, then `PLAN.md`, then `GOAL.md`.

## Constraints

- At most three open PRs for this packet at a time.
- Every PR leaves `main` buildable. A package goes in the same PR as its last
  importer's change.
- Move a file that a test, a baseline or CI reads before deleting the packet
  that holds it.
- No stubs, tombstones or archive copies for deleted packets.
- Never write to the attorney's calendar or mailbox as part of this goal.
- This repository is public. Record counts, paths and names, never client
  content.

## Acceptance Criteria

- [x] Nothing listed under What Goes exists on `main`.
- [x] Every item under What Stays still builds and passes its tests.
- [x] Only the law goals, this goal and `agent-pool-doctrine` remain
      under `goals/`. The law goals are five once the two docketing goals
      are one.
- [x] The CLI core is replaced by a smaller one, and the repository's own
      publish, check and merge route runs on it.
- [x] In-house parsers are replaced by Effect's modules and libraries that give
      the same results on the repository's own files, apart from differences
      written down as accepted. The golden digests hold, and the
      fingerprint code stays because a stored identifier uses it.
- [x] No top-level standards folder remains.
- [x] The architecture document describes `kernel`, `matters`, `intake` and `patents` as the layout
      for new law code. The present law code is not moved.
- [x] README, ROADMAP, product docs, `AGENTS.md` and the architecture standard
      describe the repository that is left.
- [x] Before and after figures for workspaces, lines, tracked files and hosted
      runner-minutes are recorded from real runs.

## Verification Matrix

| Check | Command or evidence | Required result |
| --- | --- | --- |
| Launcher size | `test "$(wc -m < goals/great-deletion/GOAL.md)" -le 4000` | Passes |
| Whitespace | `git diff --check -- goals/great-deletion` | Passes |
| Each PR | hosted required checks | Green, or each red attributed |

## Stop Conditions

- Any spend: purchases, paid services, quota top-ups or plan changes.
- Deleting a resource that holds data.
- A keep-list item turns out to depend on something listed for deletion in a
  way no small refactor resolves.
- The same blocker repeats after reasonable investigation.

## Decision log

Each later decision is one file in [`decisions/`](./decisions/).

## Exception Ledger

| Exception | Scope | Owner | Rationale | Removal condition |
| --- | --- | --- | --- | --- |
| Corpus restore tool | one command | Benjamin | The paused corpus goal needs it to bring files back. | The corpus goal closes |
| `packages/drivers/uspto` | one package without a user | Benjamin | The merged deadlines goal may use it. | That goal is written and decides |
| `ClaimLifecycle` in shared domain | one schema | Benjamin | The shared-domain README keeps it as product language for claims. | The knowledge graph rewrite decides |
| Fingerprint code in `@beep/jsonc` | three modules | Benjamin | `@beep/text` makes its stored `occurrence/v1` identifiers with it. | No stored identifier depends on it |
| Two docketing goals | two packets | Benjamin | He names the merged goal and its scope first. | The deadlines goal exists |
| `goals/agent-pool-doctrine` | one closed packet | orchestrator | `machine-tools` copies a block from it into the agent guides, and `AGENTS.md` links its rulings. | Neither reads it |
