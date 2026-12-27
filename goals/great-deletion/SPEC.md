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
packages, and `@beep/md`. The fingerprint code in `@beep/jsonc` stays. Whether a
part of npm-spec stays is decided after P7.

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

- [ ] Nothing listed under What Goes exists on `main`.
- [ ] Every item under What Stays still builds and passes its tests.
- [ ] Only the law goals, this goal, `agent-pool-doctrine` and the templates
      remain under `goals/`. The law goals are five once the two docketing goals
      are one.
- [ ] The CLI core is replaced by a smaller one, and the repository's own
      publish, check and merge route runs on it.
- [ ] In-house parsers are replaced by Effect's modules and libraries that give
      the same results on the repository's own files, apart from differences
      written down as accepted, and stored fingerprints still verify against
      golden digests.
- [ ] No top-level standards folder remains.
- [ ] Surviving law code sits in `kernel`, `matters`, `intake` and `patents`.
- [ ] README, ROADMAP, product docs, `AGENTS.md` and the architecture standard
      describe the repository that is left.
- [ ] Before and after figures for workspaces, lines, tracked files and hosted
      runner-minutes are recorded from real runs.

## Verification Matrix

| Check | Command or evidence | Required result |
| --- | --- | --- |
| Launcher size | `test "$(wc -m < goals/great-deletion/GOAL.md)" -le 4000` | Passes |
| Manifest JSON | `jq . goals/great-deletion/ops/manifest.json` | Passes |
| Whitespace | `git diff --check -- goals/great-deletion` | Passes |
| Each PR | hosted required checks | Green, or each red attributed |

## Stop Conditions

- Any spend: purchases, paid services, quota top-ups or plan changes.
- Deleting a resource that holds data.
- A keep-list item turns out to depend on something listed for deletion in a
  way no small refactor resolves.
- The same blocker repeats after reasonable investigation.

## Decision log

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug great-deletion`; add a `kind: decision` file there, never edit this block._

### Biome goes, oxlint and oxfmt replace it, 2026-12-24

Question: which tools that inventory-import does without can go here too? The answer covered Biome, Nix and Changesets.

Answer for Biome: it goes. oxlint and oxfmt do its work, as they do in inventory-import.

The whole-repository reformat happens once, in P9, when few files are left. The fifteen GritQL rules go with Biome unless oxlint already has the same rule.

Reverse: Restore the Biome configuration and rules from the recovery tag and reformat once more

### Changesets go, 2026-12-24

Question: which tools that inventory-import does without can go here too?

Answer for Changesets: they go, with their scripts, workflow steps and CLI code. No package here is published. Every real one is private, so the version bumps and changelogs have no reader.

Reverse: Restore the changeset folder, scripts and workflow steps from the recovery tag

### The citation engine and extractor are deleted, 2026-12-24

Question: does the citation engine go?

Answer: delete the engine and the extractor, eyecite included. No caller has
used either since November. They cost about 100 hosted runner-minutes per full
run, the largest single CI saving found outside the CLI.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### The claim checker and the claims batch are deleted, 2026-12-24

Question: do the patent-claim tools go?

Answer: delete the claim checker and the office-action claims batch, after
moving `ScopeRef` and `LawPrincipalId` to a surviving module. Langextract,
nlp-processing and what only they need follow. Archive search stays.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### The CLI is cut twice: dead commands now, the core later, 2026-12-24

Question: when is the repo CLI cut, and how far?

Answer: dead parts now, core after. Kb, AIMetrics, AgentEffectiveness,
HarnessLedger, History, SyncDataToTs, Architecture and Labs go alongside the
packages they serve. A later phase replaces Yeet, Ci, Quality, Cache and the
rest of the core with a smaller version modelled on inventory-import.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### Docket intake restarts only after its dry run is approved, 2026-12-24

Question: does docket intake come back on?

Answer: yes, in this order. Dry run over the mail received since it stopped on
2026-11-19. Show the operator the deadlines it found. Restart only after he
approves. Nothing is written to the attorney's calendar before that.

Reverse: Stop the service again

### Docket intake stays off, 2026-12-24

Question: the dry run is done. Does docket intake come back on?

Answer: no, it stays off. Nothing is written to the attorney's calendar. This
replaces the same day's ruling that it restarts after an approved dry run.

The deletion of the citation engine and the claim tools waited for this answer
and may go ahead.

Reverse: Restart the service after a new ruling

### Easy cleanup comes before the CLI and the packets, 2026-12-24

Question: when do the repo CLI and the goal and exploration packets get cut?

Answer: they are also a place to visit, after some easier cleanup. Later rulings
the same day refine this: finished packets go early because nothing depends on
them, and the CLI goes in two cuts.

Reverse: Reorder the phases in PLAN.md

### Finished goal and exploration packets are hard-deleted, 2026-12-24

Question: what happens to finished goal and exploration packets?

Answer: tag `main`, then delete every finished packet and stub, up to about
19,000 files. No new stubs and no archive round. Files that tests and CI read
move first.

This replaces the tombstone rule in `goals/README.md` and the closeout skill.
Those change in the same PR, or agents recreate the stubs.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### Five law goals survive, 2026-12-24

Question: which unfinished goals survive?

Answer: five law goals.

- One deadlines goal, merged from law-docketing-patent-spine and
  law-docketing-reliability.
- m365-agent-outbox.
- practice-mail-backfill.
- oppold-corpus-salvage-restoration.
- design-figure-review-loop.

Every other active or paused goal closes, CI goals included. The parked
explorations go. `beep-mode` and `grok-bot-automation` stay.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### Four named exceptions stay for now, 2026-12-24

Question: four things fall under a deletion rule but still have a possible use.
What happens to each?

Answers:

- The corpus restore tool stays. It moves out of the Corpus command group before
  that group goes, and is made runnable again. The proof uses made-up data only.
- The USPTO driver stays without a user until the merged deadlines goal is
  written. That goal decides about it.
- `ClaimLifecycle` stays in shared domain with one user. Its fate is decided with
  the epistemic packages.
- The two docketing goals stay as they are. No lane closes or merges them before
  the operator has named the deadlines goal and its scope.

Reverse: Delete the item with the phase that would have taken it

### Survivors move to the inventory-import layout, 2026-12-24

Question: which architecture do the surviving law packages move to?

Answer: the inventory-import shape, in place, after the deletions. The contexts
are `matters`, `intake` and `patents`, each with `contract`, `domain` and
`host`, plus one `kernel`. `@alchemy.run/domain` is optional.

This supersedes the 2026-11-18 model-first standard. The goals that serve that
standard close: model-first-standard, effect-cluster-host, authority-context.

`standards/architecture/DECISIONS.md` records the change in P9, when the layout
lands. Until then the current standard describes the code that exists.

Reverse: Restore the model-first standard and its decision-log entry

### Legal engines go before the database packages, 2026-12-24

P5 runs before P4. Once the claim tools, the claims batch and the scaffold entities are gone, law-practice has almost no user of the shared entity helpers or the table definitions. The database phase then deletes them instead of rewriting them. P5 merges wait for the docket intake decision.

Reverse: None needed; this only changes the order of two phases.

### AI metrics and the agent memory store go, 2026-12-24

Question: do the AI metrics pipeline and the agent memory store go?

Answer: delete both, close the memory-store goal and shut down the Phoenix
dashboard. Its data volume and the local metrics files stay until the operator
says otherwise.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit; redeploy Phoenix over the kept volume

### Nix goes, mise pins the tools, 2026-12-24

Question: which tools that inventory-import does without can go here too?

Answer for Nix: the flake, its lock, the direnv file, the dev shell and the required Nix Shell check all go. mise already pins every tool the scripts use.

The check leaves the ruleset before its job leaves the workflow. Otherwise every pull request waits for a check that never reports.

Reverse: Restore the flake, its lock and the workflow job from the recovery tag, then put the required check back

### The repository is one practice's back office, 2026-12-24

Question: what is the repository for after the cleanup?

Answer: one practice's back office. Outlook, Box and Claude are the surfaces.
There is no workbench. Code stays only while something the practice runs uses
it. The ontology skill pack and the Prose-to-Proof docs go. README, ROADMAP and
the product docs are rewritten.

Reverse: Rewrite the README and ROADMAP around a new focus

### The practice apps become one service and one extension, 2026-12-24

Question: what do the practice apps shrink to?

Answer: one always-on practice service that holds docket intake and the review
hub, and one Claude Desktop extension, practice-kg-mcp. The Claude mod keeps
only its five skill files. Identify, M365 contacts, mail tagging, the gateway
and setup go.

The software serves one practice. The box, windows-secrets and doc-text
packages and the read half of m365-mcp lose their users.

Rejected: keeping mail labels; keeping the gateway for other firms.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### Delete the named apps, labs, products and scratchpad prototypes, 2026-12-24

The operator named these for deletion with their docs and goal packets: the
architecture-lab proof app, all six labs, the professional desktop, the
architecture-lab, party, ontology and ecosystem packages, and the beep,
model-first-slices and effect-ontology prototypes in scratchpad. The practice
apps were to be consolidated or deleted. The inventory-import layout comes
later.

The aim is headspace: a smaller tree, faster CI and local checks, agents that
work better in it, and a project focused on the law practice.

The CI ontology exploration goes with the ciops lab it was written for. The
rest of scratchpad goes too, once its upstream patches are saved.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### Packages nothing reaches are deleted by default, 2026-12-24

Question: what happens to packages that nothing reaches once the named list is
gone?

Answer: delete them. One stays only if it is proven to run somewhere today.

Rejected: sparing the unused legal drivers; deleting only the named list.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### In-house parsers are replaced by libraries, 2026-12-24

Question: replace the in-house YAML, Markdown, TOML, JSONC, glob, semver and
npm-spec parsers?

Answer: yes, after the CLI shrinks. Save the JSONC fingerprint code (`Mint`,
`ActivityStart`, `ActivityRecord`, `JsoncFingerprint`) byte for byte first, with
golden digests, because stored fingerprints depend on its exact output.

This reverses two rulings of 2026-11-29: that owned formats keep one in-house
parser, and that unused engine surface is out of scope for removal.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### The CI speed goal stays while it runs, 2026-12-24

Question: the ruling that five law goals survive closes the CI goals too. Does
that include `ci-under-five-minutes`?

Answer: no. That ruling closed the goals that existed when it was made. The
operator opened `ci-under-five-minutes` ten hours later, and its pull requests
are landing now. Its README says that the packet is deleted when it is done.

The packets it replaced are deleted. Its links to them point at the commit the
recovery tag marks.

Reverse: Delete goals/ci-under-five-minutes and its roadmap entry

### The root essays and the mirror folder move to the private repository, 2026-12-24

Question: where do the four essays in the repository root and the mirror folder under docs go?

Answer: into the private repository, then they are deleted here. The public history still shows the old versions, and he knows that.

The private repository merges this one, so its prune list has to mark the copies as its own before the deletion arrives there.

Reverse: Copy the files back from the private repository

### The standards folder goes, in three steps, 2026-12-24

The operator, during step 1: clean up the standards directory too, and align
most things with inventory-import. That repository has no top-level standards
folder. It keeps short prose rules under its docs, and a handful of small
machine baselines in one ledgers folder.

The folder holds 737 files here, most of them generated. It goes in the phases
that already touch its readers:

- P2 deletes the ledgers whose gate goes with them: the cache baseline, cache
  conformance and cache qualification records, the schema catalog, the
  instrumentation catalog, the agent output census and the reports built from
  them.
- P7 deletes or shrinks the ledgers a live gate still reads: coverage, vitest
  and schema-first inventories, the fallow files, the policy-tools fingerprint,
  the comment law and the effect-law allowlist. A survivor moves to a ledgers
  folder.
- P9 replaces the prose with short rule files under docs and one architecture
  document, written for the new layout. The memory-architecture packet goes
  with the memory store, and its one-line ruling stays in `AGENTS.md`.

The split into phases is the agent's design. The operator asked for the
cleanup, not for this order.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit

### The todox and storybook apps go too, 2026-12-24

Question: which apps outside the opening list also go?

Answer: todox and storybook. The beep-effect and oip sites stay.

Todox is not law practice work. Storybook loses most of its content with the
desktop app. The Storybook deployment is destroyed before its code goes. The
todox Vercel project is the operator's to retire.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit; redeploy Storybook from the restored stack file

### Todox stays disconnected and the Storybook access goes, 2026-12-24

Question: what happens to the hosting that todox and Storybook leave behind?

Answer for todox: its Vercel project stays disconnected from this repository.
The site keeps serving its last build until the operator retires the project.

Answer for Storybook: remove both leftovers. The Storybook subject leaves the AWS
trust policy first, then its GitHub environment is deleted. The Cloudflare token
is not revoked, because other stacks use it.

Reverse: Link the Vercel project again; add the trust subject and the environment back

### Research, Files, Image, Corpus and Qa commands go, 2026-12-24

Question: which of the research, files, image, corpus and QA commands are still
used?

Answer: none. All go. Drawings stays, with the one QA module it needs moved to
it.

The daily research and repo-card timers stop before the deletion reaches the
main checkout. One script outside this repository calls the files matcher and
is repointed. The three browser-QA skills and the research folder follow.

Reverse: Restore the paths from the recovery tag or from the parent of the deleting commit; re-enable the two research timers

### The home-made comment scanner goes; an oxlint rule takes its place, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "the limit on new comments in 50 packages not yet cleaned" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for `laws comments` only.

What the required job Repo Sanity still refuses:

- through `lint:oxlint` and the rule `beep/no-comments`: a prose comment, JSDoc on a declaration that is not exported, a directive that switches this rule off, and a suppression that is not allowed, such as `@ts-ignore`. This holds in every linted file outside the override in `.oxlintrc.json`. Lint Policy runs the same task;
- through `lint:decisions`: a `// decision: <slug>` line that names no decision file.

The override lists 46 package paths and two root files that still hold old comments. A test in `@beep/lint-rules` refuses any path beyond those 48, so no new path can join it.

What nothing refuses any more:

- a new comment in one of those 48 paths. The rule only warns there, and `lint:oxlint` hides warnings. The scanner refused growth;
- a new comment in a script below `.claude`, which oxlint does not read.

Also gone: the hint in the commit hook, which never blocked a commit, and the scan in the local cheap gates of `yeet`.

Rejected: keeping a count of comments per package, because that count was the pending list the scanner needed.

Lane goals/great-deletion-p7-comment-rule

Reverse: Revert the pull request that adds this file; it restores `laws comments`, its strip tool, its pending list, its tests and its Turbo tasks

### Effect's own modules replace the parsers first, 2026-12-25

Question: which libraries does P8 try first?

Answer: Effect's own modules for reading: `effect/encoding/Yaml`,
`effect/encoding/Toml`, `effect/encoding/Jsonc`, `effect/Glob`, `effect/SemVer`
and `effect/SemVerRange`. Where they cannot do the job, `yaml`, `jsonc-parser`
and `micromark`, which the root catalog already lists.

Effect's modules cannot edit a file in place, and Effect has no Markdown or
npm-spec parser that we found.

Rejected: one dedicated library per format; choosing per format later.

Reverse: Name another library per format in a new decision before P8 moves that format

### Goals are plain folders, 2026-12-25

A goal is a plan, its decisions and a status line. One check of about 150 lines
refuses dead links and commands that do not exist. A small `goals done` refuses a
goal that still has open pull requests.

About 50,000 lines go, with `/explore` and the duty to write a reflection. The
session log and its start message go too. T3 threads hold that information.

Reverse: Restore the packet commands from git history

### The knowledge checks go; one small link check takes their place, 2026-12-25

Question 11 of 2026-12-25 said that tools check our own notes before each merge: goal folders with a machine-readable
description, links between plans and statements in documentation. It named the ruling "every check still runs before merge
at the same depth" and asked: "May goals become plain folders with one simple check?"

Benjamin's answer: "Plain folders (Recommended)". The option read: "A goal is a plan, decisions and a status line. One check
of about 150 lines refuses dead links and commands that do not exist, and a small `goals done` refuses a goal with open pull
requests. Then: about 50,000 lines go, with `/explore` and the duty to write a reflection. Nothing checks any more whether
goal descriptions are complete, statements in documents are still true, or the last checks of a goal were green."

This amends the rule "every check still runs before merge at the same depth"
(`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for these checks only: `knowledge doctor`,
`knowledge semantic-delta`, `knowledge refs --check` and `lint roadmap-refs`.

`beep docs links` takes their place, as the root task `docs:links`. Two jobs run it: Lint Policy, for code pull requests and
pushes to `main`, and Docs Policy, for pull requests that change only documents. It refuses, in live documents:

- a relative Markdown link to a file or folder that does not exist;
- a `bun run beep` command, in code, whose words name no command;
- a document that the Markdown parser cannot read.

Live documents are `AGENTS.md`, `docs/`, `.patterns/`, `.claude/skills/` and the `README.md`, `SPEC.md` and `PLAN.md` of every
open goal. Dated records in them are not read, and a vendored skill is read for links only.

No longer refused before merge:

- incomplete goal descriptions, statements in documents that are no longer true, and a goal whose last checks were not green;
- dead references in `standards/`, `explorations/`, `.github/` and the other files of a goal;
- a repository path in inline code that does not exist;
- an unknown option of a known command, such as `beep yeet open --nope`;
- home-relative paths such as `~/src/x`, temporary paths such as `/tmp/x`, the bare name of a machine's folder tree, and home
  folders of placeholder users.

Still refused elsewhere: the absolute home path of a real user, by `laws private-home-paths` in Repo Sanity.

Lane goals/great-deletion-p7-docs-links

Reverse: Revert the pull request that deleted the `knowledge` group; its baseline and its mint workflow come back with it

### Plain lint rules take the place of the code law scanners, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace the home-made style checkers although they cannot take over everything. It named as lost, among others: "import rules inside examples in documentation; the bans on `typeof` and `switch`" and "small checks on Markdown code blocks, opaque types, tracked shell scripts and compiler settings".

Benjamin's answer: "Replace all (Recommended)". The option read: "Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for the commands below only.

Commands that end:

- `laws effect-imports`, `laws effect-fn`, `laws native-runtime`, `laws terse-effect`, `laws allowlist-check`, `laws tracked-shell-allowlist`, `laws no-tracked-python`;
- `lint deprecated-apis`, `lint circular`, `lint jsdoc`, `lint opaque-roundtrips`, `laws markdown-fences`, and the scanner of package test imports;
- `quality tsgo-rules`.

What the Lint Policy job still refuses:

- through `lint:oxlint` and the root `.oxlintrc.json`: the root and folder barrels of `effect`, relative imports of package source in package tests, a function that returns `Effect.gen`, and native collections, errors and Object, Array and Date helpers in production source;
- through direct oxlint scripts: deprecated APIs (`lint:deprecated-apis`), import cycles (`lint:circular`), exports without JSDoc (`lint:jsdoc`);
- through `git ls-files`: tracked Python (`lint:no-tracked-python`), also when only documentation changes.

Scripts under `.claude` and generated files keep the import rules only; the last override of `.oxlintrc.json` switches the others off there. Package scripts get every rule.

The required Check job refuses `new Date()` (`globalDate`) and part of the Effect.fn law (`effectFnOpportunity`).

What nothing refuses any more, as the question said:

- barrel and test imports in JSDoc and Markdown examples, and Markdown code blocks that do not compile;
- `typeof` and `switch`;
- opaque type round trips, and shell scripts missing from the tracked list;
- compiler settings that differ from the root map, and `@effect-diagnostics` directives without an accepted reason.

`laws terse-effect` only gave advice. Its advice ends too.

Four smaller changes that the question did not name:

- `lint:deprecated-apis` stops at the first of its three parts with a finding, so later findings appear on the next run. The proof that the parts cover every file is gone, and so is the fallback to the Go engine.
- `lint:circular` no longer counts the files it read. It still fails when a target holds no source file.
- `lint:no-tracked-python` no longer exempts gitlinks, which makes it stricter.
- `yeet repair` no longer rewrites imports and terse forms by itself.

Kept, because `tsconfig-sync --check` does not refuse the same cases: `lint tsconfig-overlay` and `lint package-test-typecheck`.

Lane goals/great-deletion-p7-laws-to-rules

Reverse: Revert the pull request that adds this file; the scanners, their Turbo tasks, tests and allowlist come back with it

### Machine tools move out of this repository, 2026-12-25

The account and quota overview, the list of AI models and the cleaners for
temporary files and reference copies move to the operations repository of the
workstation. They serve machines, not the practice.

Both copies run side by side for a week. `beep accounts status` keeps working
through a small link. The other callers are pointed to the new place first.

Reverse: Point the callers back to the commands here while both copies run

### Markdown is read with the mdast packages, 2026-12-25

Question: what reads Markdown once the in-house parser is gone?

Answer: `mdast-util-from-markdown` and `mdast-util-gfm`, declared next to
`micromark`. They build the document tree that `micromark` itself does not.

Rejected: a small reader of our own over the tokens of `micromark`.

Reverse: Remove the two mdast packages and read micromark's tokens directly

### New CLI code does not import the in-house parsers, 2026-12-25

Question: does the smaller CLI core of P7 already use the replacements?

Answer: yes. Code newly written in P7 does not import the in-house parsers.
Existing code keeps them until P8. The order stays as ruled: the CLI first, the
parsers after.

Rejected: keeping P7 and P8 separate; moving the parsers before P7.

Reverse: Let P7 import the in-house parsers again and move those imports in P8

### No local check before a push, 2026-12-25

Agents push without a local check, for good. The local check command, its receipt
and the code that shares out local compute go, about 17,000 lines. An agent can
still check a single package.

A pull request opens as ready for review, so all its checks run at once. While the
work goes on, the label `owner-merge-hold` stops the merge. This replaces the rule
of 2026-11-13. A draft gets the light checks only. No label starts the heavy checks
for an outside contributor.

Reverse: Revert the pull request that deletes the local check command

### npm-spec is decided after P7, 2026-12-25

Question: what happens to `@beep/npm-spec`? `npm-package-arg` sorted only 13 of
18 test entries into the right kind. It refuses the workspace, catalog, link and
portal protocols, and it accepted an invalid tag.

Answer: decide after P7. Delete the package if nothing that is left needs it.
Otherwise keep only the part that sorts dependency entries, with Effect reading
the version ranges. That part would then be a named exception to the ruling that
all seven parsers become libraries.

Today three packages depend on it: `github-actions`, `lockfiles` and
`package-json`.

Rejected: `npm-package-arg` with our own additions; keeping the package whole.

Reverse: Rule on npm-spec before P7 ends

### One Gate check stands for the merge rules, 2026-12-25

One check named `Gate` stands for the eleven quality checks that `main` requires
today. The secret scan and the security scan stay required under their own names.
The checks that GitHub does not require yet join `Gate` too, so each of them blocks
a merge.

An agent may change the live merge rules, under these conditions:

- `Gate` has agreed with the eleven checks on at least ten pull requests.
- The old rules are saved first and can be put back in a minute.
- Auto-merge is switched off.
- Every open pull request takes in `main` once afterwards.

From then on nobody merges over a failed required check, and nobody skips the 20
minutes for review. If the checks themselves are broken, only the operator merges,
on the GitHub page. The bypass right of the merge App ends. Only administrators
keep one.

Reverse: Restore the saved merge rules and the old required check names

### One small oxlint rule replaces the schema-first checkers, 2026-12-25

Question: a 5,300-line checker enforces the rule that data models are written as schemas first, with a list of 127
entries that are all accepted exceptions. May one small rule replace it?

Benjamin's answer on 2026-12-25: "Small rule (Recommended)". It refuses an exported plain type for data in the domain
packages. The rule itself stays in the instructions. On the same day he answered "Replace all (Recommended)" for the
home-made code style checkers, which covers the tooling variant.

This amends the rule "every check still runs before merge at the same depth"
(`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for these two checkers only: `lint schema-first`
and `lint tooling-schema-first`.

The job Lint Policy proves what is left. Its oxlint step runs `beep/no-exported-data-type-in-domain`, which refuses an
exported interface or object type under the source folder of every domain package. It has no list of exceptions. Like the
old checker it allows a type that shares its name with an exported schema, and a shape whose members are all functions.

The rule reads syntax only. It does not see data written as an array, `Record`, `Partial`, `Pick`, a mapped or conditional
type, a generic with a default, a plain class, or an interface inside an exported namespace.

No longer refused before merge:

- an exported plain data type outside the domain packages;
- a plain data model written as `S.Class`, and a redundant `as const` inside `LiteralKit`;
- `object-struct-schema`: a top-level exported schema that is a bare `S.Struct` instead of a branded `S.Opaque` over it;
- `SFV4-fn-schema`: an inline object type as a parameter or return type of an exported, non-generic function, in a `.ts`
  file that already builds schemas;
- `SFV4-codec-static`: a new use of `withCodecStatics`, or of `withStatics` to attach a schema codec function (decode,
  encode, `is`, `asserts`, `toEquivalence`) to the schema;
- `SFV4-opaque-wrapper`: a new use of the `Defect` or `OpaqueUnknown` wrapper from `@beep/schema` instead of `S.Defect` or
  `S.Unknown`;
- the other pattern cards of the old checker: hand-written guards, normalization, null returns, Option spreads, wrappers
  around upstream defaults, broad number and string domains, unused static helpers, missing arbitrary tests, equivalence
  overrides, codecs at boundaries and defaults outside the schema;
- in the tooling packages: file names, exported interfaces, `Data.taggedEnum`, service identifiers and annotations, and
  native runtime calls in four files. No job ran that checker.

Still refused elsewhere: a schema class without a brand, `JSON.parse` and `S.Number`, by the Effect diagnostics in Check.

Lane goals/great-deletion-p7-schema-lint

Reverse: Revert the pull request that deleted the checkers; the inventory and the policy file come back with it

### Only the fingerprint code of the parsers stays, 2026-12-25

Question: which code of the parser packages is left after P8?

Answer: only the fingerprint code: `Mint`, `ActivityStart`, `ActivityRecord`,
`JsoncFingerprint` and the limits it uses. It stays in `@beep/jsonc` under the
same import names until P9. Callers import Effect or the library directly.

The one possible addition is the part of npm-spec that is decided after P7.

Rejected: a thin wrapper per format; one shared text package.

Reverse: Restore the parser packages from the recovery tag or from the parent of the deleting commit

### A replacement parser is proven on our own files, 2026-12-25

Question: what must a replacement prove before an in-house parser is deleted?

Answer: the same results on every tracked file, version range and glob pattern
the repository uses, and all 14 golden fingerprint digests unchanged. Each
difference we accept is written down in this folder. The large fixture suites go
with the old parsers.

Rejected: matching every fixture; checking the digests only.

Reverse: Add the fixture suites back to the exit criterion of P8 before the old parsers are deleted

### Standard lint rules replace our own checkers, 2026-12-25

A rule of about 120 lines refuses an exported plain type for data in the domain
packages. It replaces the schema checker of 5,300 lines and its ledger. "Schemas
first" stays in the instructions.

Rules of oxlint replace the other checkers, about 16,000 lines. Lost on purpose:

- some rules on how Effect tests are written
- import rules inside documentation examples
- the bans on `typeof` and `switch`
- the limit on new comments in packages that are not cleaned yet
- small checks on Markdown code blocks, opaque types, tracked shell scripts and
  compiler settings

Both change the rule in `docs/runbooks/ci-hosted-settings.md` that no check is
dropped for speed. The pull requests that make the change add a decision file to
this goal.

Reverse: Restore a checker and its ledger from git history

### The home-made test-style checker goes; two oxlint rules take its place, 2026-12-25

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "some rules on how Effect tests are written" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for `lint effect-vitest` only.

What the Lint Policy job still refuses, through `lint:oxlint` and the root `.oxlintrc.json`:

- `no-restricted-imports`: a test file or test helper that imports `vitest` (other than `vi`) or `fast-check`. The old rule EV011 refused plain `vitest` only beside Effect code, so this one is wider. `vi` stays allowed because Vitest hoists `vi.mock` and `vi.hoisted` only when `vi` comes from `vitest`.
- `beep/no-manual-effect-runtime-in-tests`: a test that runs an Effect by hand (old rule EV001). It was a warning and is now an error. In a `*.test.*` or `*.spec.*` file it refuses every manual runner, also one imported by name from `effect/Effect`. In any other file below a `test` folder it refuses a runner inside the callback of `it` or `test`, also `it.each`, `it.only` and `it.effect`. A helper there may still run an Effect outside such a callback. It is wider than EV001 in one respect: it also refuses `ManagedRuntime.make`, `runPromiseExit`, `runCallback` and the `*With` runners.

The rule's debt table still admits four runners in `apps/oip-web/test/oip-web.test.tsx`, which the old inventory accepted too.

The Effect diagnostics of the type check still cover part of the layer and scope advice: `strictEffectProvide`, `multipleEffectProvide` and `floatingEffectInVitest`.

What nothing refuses any more:

- a part of EV001, only in files below a `test` folder that are not named `*.test.*` or `*.spec.*`: a runner in a function of the same file that a test callback calls, or that is passed to `it` by name; and a runner in a test registered other than through `it` or `test`, such as the bare `effect`, `live`, `prop` and `layer` exports of `@effect/vitest`, a namespace import (`V.it`), or an `it.layer` callback parameter with another name;
- a layer provided per test (EV002), a hand-written resource wrapper (EV003), `Effect.scoped` around a whole test body (EV004);
- `Effect.result` where `Effect.exit` fits (EV005), hand-written assertions on Option and Result (EV006), property assertions that bypass `it.effect.prop` (EV007);
- a TestClock that can stall (EV008), `it.live` without a reason (EV009), a shared TestClock moved by one test (EV015);
- the real file system in a test (EV010), a hand-made service mock (EV012), a retry loop (EV013), a resource layer without a hook timeout (EV014).

Also gone: the pass over changed test files in `yeet final-check` on a worker, the census and its timings, and the finding counts that `yeet ready` compared after a merge of `main`.

Rejected: porting the other rules to oxlint, because their entries were almost all accepted exceptions.

Lane goals/great-deletion-p7-test-style-lint

Reverse: Restore `lint effect-vitest`, its two ledgers, its tests and its Turbo tasks from the parent of the commit that adds this file

### The md package goes with the parsers, 2026-12-25

Question: what happens to `@beep/md`? The earlier parser ruling does not name it.

Answer: delete it in P8. This widens that ruling. Four source files outside the
package import it: the Yeet report, the Codex findings packet, the skill
projection and the docgen printer. They print Markdown with a small helper or
with the library instead. One CLI test imports it too and changes with them.

Rejected: keeping it on the library's tree; leaving it to P7.

Reverse: Restore packages/foundation/modeling/md from the recovery tag or from the parent of the deleting commit

### Three documentation checks end, 2026-12-25

Three checks end: the count of faults in source comments (JSDoc Ratchet), the
generated interface pages (Docgen) and the limit on type check work per package.

Code examples are still compiled and run before each merge, and every package keeps
its type check.

This changes the rule in `docs/runbooks/ci-hosted-settings.md` that no check is
dropped for speed, for these three. The pull request that ends them adds a decision
file to this goal with the name of each check.

Reverse: Restore the jobs and their baselines from git history

### What else the core phase keeps and drops, 2026-12-25

Kept: the coverage count, the property tests, semgrep and Fallow all run before each
merge, as today.

Dropped:

- The merge of stacked pull requests. A pull request goes straight to `main`.
- The import of Codex Cloud findings and the paid local scan.
- The reviewer command. The App stays registered at GitHub.
- The weekly update of 49 copied skills. The ten changed ones become our own files.
  A fingerprint still shows changes, and licence notices stay.
- The long merge text. The commit on `main` carries the title and the co-authors.

The type check and the code rules may move to GitHub's free machines where a trial
shows that the memory is enough. A trial that needs more than 53 free jobs stops.

Reverse: Restore the part in question from git history

### What the library cut keeps, and what follows it, 2026-12-25

Library code goes when nothing outside its own tests reaches it. `@beep/colors`,
`@beep/rdf` and `@beep/sbom` go completely, and forty other packages lose modules.

Kept, although nothing uses them today:

- `sanitizeAnchorHref` in `@beep/ui` refuses unsafe link targets. It is small, and the
  next component with a link needs it.
- `assertAllowedRemoteHost` in `@beep/schema` checks a host against an allowed list. A
  security check is not deleted as a side effect of this cut.
- Two deny rows in the bundle check of `practice-kg-mcp` name a deleted folder. They cost
  nothing and refuse its return.

A small follow-up deletes the rest: `promote` and `ProposedClaimRecord` in
`@beep/epistemics`, with them the package `@beep/annotation`, two unused wrappers of the
repository safety check in ai-sync, and the media type tables that only a test reads.

The retired vocabulary terms stay in the identity registry as deprecated, so a stored
record that names one can still be read.

Reverse: Delete the two helpers with their tests. Bring a deleted module back from git history.

### The ruleset requires Gate, Secret Scanning and Security, 2026-12-26

Benjamin's answer to question 5 of the CLI round, second part. `Gate` takes the place of 11 names
in the ruleset of `main`. Secret Scanning and Security stay under their own names.

- The live ruleset changes first, then this change merges at once. `ci ruleset --check` and the
  deploy guard in `@beep/infra-github` compare the code with the live settings.
- `required` in the lane list still means that a merge needs the lane. `ci ruleset --check` reads
  the lanes behind `Gate` as `Gate`.
- A relaxed merge judges each check behind `Gate` by name. If it judged only `Gate`, one red check
  on `main` would excuse every fault of a pull request. `Gate` is judged beside them. A reason
  given for one check does not cover `Gate`, which can be red for a second cause, such as a
  skipped heavy lane. When `Gate` is red on `main` too, a missing lane does not hold a relaxed
  merge. That is the rule for unfinished checks since S11, and this change keeps it.
- Hosted Lint Policy still leaves the JSDoc and home path checks to JSDoc Ratchet and Repo Sanity,
  because `Gate` needs both jobs.
- GitHub counts a skipped check as passed. The 11 names did not hold a pull request whose heavy
  lanes were all skipped. `Gate` does (tested on #3991).
- The merge App keeps its right to pass over the rules for now. It ends in a separate live edit
  after Yeet is deleted.

Order of the switch, and of its reversal:

1. Ask the orchestrator to stop relaxed merges. An older checkout knows only the live names and
   would accept a new fault while `Gate` is red on `main`.
2. Wait until no run of `deploy-infra-github.yml` is open, so that no deploy writes over the edit.
3. Save the ruleset, change the three names, read it back and compare everything else.
4. Merge this change, wait for its deploy, and read the ruleset again.
5. Relaxed merges start again only from a checkout that contains this change.

Reverse: Put the saved JSON of ruleset 10240248 back, then revert this change. This works while the 11 jobs behind Gate keep their names.

### Heavy lanes run on every ready pull request, 2026-12-26

Benjamin's answer to question 7 of the CLI round: a pull request opens as ready, the label
`owner-merge-hold` stops the merge while work goes on, a draft gets only the light checks, and no
label starts heavy checks for outside contributors. It replaces the label rule of 13 November.

What follows from it:

- The job `heavy` in `check.yml` carries the whole rule as its condition: a push to main, a merge
  group, or a pull request that is not a draft and comes from this repository. The workflow
  `heavy-admit.yml`, the job Heavy Admission and the command `ci admission` are gone, so each pull
  request run has one job less in front of the heavy lanes.
- The label `ready-for-heavy` starts nothing. The job that opens the pin pull request for the CI
  binary still sets it, and the list of labels keeps it until that job is rewritten.
- A stack layer, and a pull request from a worker machine, open as ready with
  `owner-merge-hold`. They were drafts with the label before, and a draft now runs no heavy lane.
  Yeet opens a draft, sets the label and then marks it ready. A failed call leaves a draft, which
  nothing merges, so there is never a moment when the pull request is ready and not held.
- The heavy lanes of a fork's change run only after somebody with write access has read it and
  pushed it to a branch here. Those lanes run on our own runners. Each lane in `heavy.yml` has the
  same condition as the calling job, because a pull request can change its copy of `check.yml` but
  not `heavy.yml@main`.
- `yeet ready` asks a draft for no green `Heavy / *` run, because those lanes start at the flip.

Reverse: Revert the commit that deleted heavy-admit.yml. It brings back the label rule, the job Heavy Admission and `ci admission`.

### One job named Gate judges the checks a merge needs, 2026-12-26

Benjamin's answer to question 5 of the CLI round: `Gate` replaces 11 of the 13 required checks.
Secret Scanning and Security stay required under their own names. This change adds the job and
does not make it required. That is a later step, after at least ten pull requests on which `Gate`
is red exactly when one of its 11 checks is red or missing.

- `Gate` reads the shard jobs of Lint, Test Unit and Test Integration. Their joins are skipped
  when all is well, so they cannot show that the shards ran.
- A job may be skipped only when Change Profile or Test Plan gives the reason. A missing,
  cancelled or unreadable answer is red. An empty integration list on a code change is red.
- For the heavy lanes it reads the result of each lane. Lint Policy and Build are not required
  today, so it prints them and they do not decide.
- `Gate` is red on a draft and on a pull request from a fork, because no heavy lane runs there.
- Yeet reads `Gate` on a draft as skipped. Otherwise `yeet ready` could never make a draft ready
  once `Gate` is required. It counts each of the 11 checks as required on a draft, also when the
  ruleset names only `Gate`, so a red one still refuses.
- On a ready pull request a red or pending `Gate` holds Yeet like every other check. That is wanted
  while it runs beside the others: a `Gate` that is red alone is a fault to find before the switch.

Reverse: Delete the job gate from check.yml and skipDraftGate from CheckOutcome.ts. While Gate is not required, nothing depends on it.

### The old Yeet commands run the new pull request commands, 2026-12-26

Benjamin's answer to question 7 of the CLI round, and step 5 of the plan: every caller uses
`beep push` and `beep pr`.

- `yeet merge-gate`, `merge`, `open`, `ready` and `reply` run `pr merge`, `pr open`, `pr ready` and
  `pr reply`. `yeet publish` and `yeet gh` have ended: they name what to use and fail.
- Three cases stay on the old gate until step 6: `--relaxed`, `--force-window` and a stacked pull
  request. So does every pull request while `main` requires the `beep-reviewer` check.
- `AGENTS.md` asks for no local check before a push. The yeet skill is one page.
- The hooks that read Yeet's inbox end. The push guard refuses a push when it cannot run; until now
  it let every command run in that case. A plain git command still runs, so `git status` works in a
  checkout without an install.
- The approved permissions lose the seven Yeet commands and gain `beep push`, `beep pr open`,
  `beep pr list` and `beep pr reply`. `beep pr merge` is not among them.

Where this differs from the plan:

- `yeet inbox` still lists and acknowledges rows, because the monitor and its jobs write rows until
  step 6. The plan had it print the new commands.
- `yeet-pr-wave-notifier.sh` stays until step 6, because the monitor starts it.
- A merge no longer comments on the other open pull requests of the same goal. `yeet siblings <pr>`
  lists them, and `AGENTS.md` tells their owners to merge `main`.
- The test that compared the gate list of `yeet final-check` with three documents goes: the
  documents no longer hold that list. No other test reads `AGENTS.md`, so a pull request that changes
  only that file now takes the documentation route in CI.

Reverse: Revert the pull request. The old handlers are still in Yeet until step 6, so the names point back at them at once.

### Three retired checks stay deleted, 2026-12-26

#3925 deleted the checks `retired-effect-paths`, `retired-iri-authorities` and `schema-tag-idioms`,
about 4,300 lines with their tests. It cited `2026-12-24-cli-in-two-cuts.md`, which does not name
them, so nobody had ruled on them.

The campaign agent asked Benjamin on 26 December and got no answer within an hour. The agent then
chose its recommended option: they stay deleted. This is the agent's choice, not a ruling by
Benjamin.

What this leaves:

- An old Effect import path in code still fails the type check.
- Nothing refuses an old Effect path in a document, an old web address, or a schema tag written by
  hand. A quick search on that day found no `effect/unstable` import and no simple hand-written tag
  in source. It did not look for old web addresses.

Reverse: Restore the three checks from the parent of commit 2abd3dd51c6 (#3925).

<!-- beep:decisions:end -->

## Exception Ledger

| Exception | Scope | Owner | Rationale | Removal condition |
| --- | --- | --- | --- | --- |
| Corpus restore tool | one command | Benjamin | The paused corpus goal needs it to bring files back. | The corpus goal closes |
| `packages/drivers/uspto` | one package without a user | Benjamin | The merged deadlines goal may use it. | That goal is written and decides |
| `ClaimLifecycle` in shared domain | one schema with one user | Benjamin | It goes or moves with the epistemic packages. | P4 |
| Two docketing goals | two packets | Benjamin | He names the merged goal and its scope first. | The deadlines goal exists |
| `goals/agent-pool-doctrine` | one closed packet | orchestrator | `beep models` copies a block from it into the agent guides. | P7 replaces that command |
