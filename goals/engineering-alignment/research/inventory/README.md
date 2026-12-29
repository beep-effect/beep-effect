# Engineering alignment inventory

This folder holds the reconciliation for the first acceptance item of the [engineering alignment goal](../../SPEC.md). It covers every reference law, standard and file kind and every baseline workspace. Each row gives the Beep check that covers it, the owner, an example that passes, a counterexample that must fail, the gap that remains, any omission with its reason, and a priority.

These files are research. Nothing reads them and no check depends on them. They change only when a later inventory replaces them.

## Revisions

| Name | Repository | Commit | What it fixes |
| --- | --- | --- | --- |
| Reference | [Inventory Import](https://github.com/beep-effect/inventory-import) | `c80f6a18b95` | The 111 laws, 41 standards and 67 file kinds, read from the tables in its `docs/map.md` |
| Baseline | beep-effect | `f5b5c814efa` (#4041) | The 65 workspaces the root manifest matched when the goal started |
| At #4046 | beep-effect | `ca2f27623f5` | Main through #4046, while #4047 was still open. Column `status_at_4046` is judged here |
| Main | beep-effect | `e8b293c1f9b` | Main through #4061. Every other column is judged here |

`main` matched the baseline's 65 workspaces at both later commits. Three pull requests were open when the delta was judged: #4062, which vendors Alchemy from kept archives, #4063, which removes the inherited suppressions, and #4064, which removes the IRI coverage exclusions and refuses inline coverage skips. None of them is judged here and no row depends on any of them. #4062 changes the root `package.json`, `tsconfig.json`, `syncpack.config.ts`, `CiLane.ts` and 70 other files, and 21 rows cite one of them in `evidence`. #4063 changes 38 files, among them every file that holds an inherited entry, `no-inline-suppression.ts` and `oxlint-sources.ts`, and 49 rows cite one of them. #4064 changes 6 files, among them `Iri.ts`, `no-inline-suppression.ts` and `oxlint-sources.ts`, and 28 rows cite one of them. Those citations need checking again when each merges.

## Main through #4046 and what came after

The first pass judged every row at `ca2f27623f5`, main through #4046. #4047 was still open then, and rows that depended on it were marked `in-flight`. Fifteen pull requests then merged, #4047 to #4061. Each was read in full and every row it touches was judged again at `e8b293c1f9b`. A second reader checked the rows judged for #4047 to #4054. The rows judged for #4055, #4056 and #4058 to #4061 were read once, against the source at `e8b293c1f9b`.

| PR | Merge | What changed | Effect on the inventory |
| --- | --- | --- | --- |
| #4047 | `d98d22d4623` | Adds `oxlint:beep/model-role-exports`. A `.command` or `.event` file in domain or contract source must export one Alchemy `Command` or `Event` class under that role name, with a literal tag equal to the file stem. In domain it must also export `decide` or `evolve`. A port or a command beside an event is refused. | `.port.ts` moves from `in-flight` to `partial`. `block-files`, `.command.ts`, `.event.ts` and three workspaces cite the rule. It matches no file at main. The merged rule differs from the open head: handlers may be destructured, and a tag that differs from the stem asks for a rename. Examples and line numbers were moved to match. |
| #4048 | `3b57ce571ce` | test-runner: the fault wrapper must cover every derived FileSystem method, and `realPath` behaves as Node's does. | No status changes and no new check, because the new tests guard test-runner's own behavior. Debt counts in five laws moved by a few places, and test-runner now has 49 test files. |
| #4049 | `1016bbf0ca3` | github-commands: explicit public leaves `./CommandNeutralizer` and `./WorkflowCommand`, a closed `./internal/*`, no `src/index.ts`, and a package-local identity leaf. | Two new checks, `test-harness:github-commands-public-leaves` and `test-harness:github-commands-identity-leaf`. `internals` moves from `gap` to `partial`. `identity`, the internals standard and the github-commands workspace cite them. `sweeps` moves to Migrate remaining shared code, because the GitHub Commands rewrite is done. Eleven workspace rows misstated `lint identity-registry`, which also accepts a package-local leaf, and were corrected. cli-kit and github-actions now import the new leaves. |
| #4050 | `0137255f728` | `beep/no-comments` accepts exactly `// hazard: <invariant>` on its own line inside a function body, and reports other warning-shaped comments as `bad-hazard`. | `oxlint:beep/no-comments` and its suppression grammar record `pr-4050`. `hazards`, `comment-paths`, `provenance` and the documentation standard cite the change. No status changes. Debt counts in nine laws, the documentation standard and the lint-rules workspace were recounted. |
| #4051 | `59616f49de4` | CI: the pinned beep CI binary moves from `beep-ci-14deaef435e0` to `beep-ci-1016bbf0ca3c`. | No row changes. The pinned binary runs CI plumbing such as `beep ci change-profile`. Among the CI commands, the two pins differ only in a fallback dropped from `CiGovernance.ts`, and every lane command cited here runs from the checkout through `bun run beep`. |
| #4052 | `fef28a36bbd` | `beep/model-role-exports` now reads every domain and contract source file. A Command outside a `.command` file is refused. So is an Event outside an `.event` or `.command` file, unless a domain `.view` or `.stream` file declares a View or Stream beside it, and an Aggregate or Decision outside a domain `.aggregate` or `.decision` file. | `.aggregate.ts`, `.decision.ts`, `.view.ts` and `.stream.ts` move from `gap` to `partial`. `oxlint:beep/model-role-exports` records `pr-4052`. `block-files`, `.command.ts`, `.event.ts`, `.handlers.ts` and four workspaces were judged again. The rule still refuses no file at main, because no domain or contract source imports `@alchemy.run/domain`. |
| #4053 | `9be72169a33` | Adds `oxlint:beep/model-role-imports`. Slice source must import a `.command` module's `Command` and an `.event` module's `Event` through a namespace import. Domain tests must do the same for `decide` and `evolve`. | One new check. `block-files`, `.command.ts`, `.event.ts` and three workspaces cite it. No status changes, and it refuses no file at main. `@beep/lint-rules` now has 21 source files, and `apps/beep-effect-web` lists 13 beep rules off for generated files. |
| #4054 | `1552dabc6c4` | Extends `oxlint:beep/model-role-imports`. A namespace import of a `.command` or `.event` module whose stem is PascalCase, a type-only one included, must be named for the stem. The reference law reads only named picks, so this goes beyond it. It also adds a friction receipt to the goal's `OPPORTUNITIES.md`. | `model-role-imports` now records `pr-4054` as a later change. `block-files`, `.command.ts`, `.event.ts` and `@beep/lint-rules` describe the namespace rule, and `.command.ts` and `.event.ts` cite its new fixtures. #4054 inserts 7 fixture lines into `oxlint-sources.ts`, so the 57 citations of lines past 51 moved by 1 or 7 lines; each cited line reads the same at both commits. No status changes, and it refuses no file at main. |
| #4055 | `05838e313fc` | Adds business slice package layouts. `create-package --family context` derives `packages/<slice>/<layer>`, the name `@beep/<slice>-<layer>` and the manifest `beep` block from a name such as `review-domain`, for the layers contract, domain, host, local and web. Every create, and `beep fallow boundaries` for every workspace, refuses a manifest under such a path whose name or `beep` block disagrees with it, and a context claim anywhere else. `packages/shared/domain` and `packages/law-practice/domain` need no `beep` block while they keep their names. | `generator:create-package` and `fallow:boundaries` record `pr-4055`. `new-packages.md` cites the slice family and gains a passing example; its failing example is now a foundation package whose directory differs from its name, which is still accepted. `boundaries`, `@beep/law-practice-domain` and `@beep/shared-domain` describe the name and metadata check, and `@beep/law-practice-server` notes that `server` is not a slice layer. Line moves in `CreatePackage.command.ts` and `create-package.test.ts` moved their citations. No status changes. |
| #4056 | `9dd787079fa` | Grows Fallow's slice-layer role rules from 4 to 12, after the layer table of `docs/architecture.md`. The foreign-only rules compare slices, and `packages/shared/domain` is exempt as a target. Rewrites the slice section of that document: a layer table (`:118-124`) replaces the graph rewrite layout, the sentence on public subpaths and internals goes, and the Domain endings become command, event, aggregate, decision, rejection and value. | `fallow:boundaries` records `pr-4056`. `boundaries`, `imports.md` and the domain, server, drivers and practice-service workspace rows describe the new rules. The 10 kind citations of rewritten lines were judged again: `.handler.ts` is now unused because no row lists it, `.aggregate.ts` and `.decision.ts` are now the same because the Domain row lists them, and `.port.ts`, `.schema.ts`, `.rules.ts` and `.memory.ts` note what the Domain row dropped. `internals.md` takes `effect-imports.md` as its counterpart. No status changes. |
| #4057 | `2feeed8b019` | Adds this inventory. | It changes no check. |
| #4058 | `04d6bb8708f` | Rewrites `oxlint:beep/model-file-folder` into the reference's owner registry for the five slice layers. Every source file of a domain, contract, web, host or local slice package except an `index.ts` barrel must carry one kind its layer owns, `.tsx` only for component and screen, with commands, events, ids and values in their folders, the renamed `.store`, `.gateway` and `.hooks` endings refused, kind-free camelCase files under `internal/` (web may hold only `internal/identity.ts`) and a host entry at `src/bin.main.ts`. Moves the four ids of `packages/shared/domain` into `.id.ts` files under `src/values/` and closes its `./*` export. | `model-file-folder` records `pr-4058`. The 56 kinds without a check become `partial`, since the rule keeps each ending out of the slice layers its reference layers exclude but reads no other package. `module-folders` becomes `partial` for the web `values/` folder. `.id.ts` now counts 4 files and takes `MatterScope.model.ts:77` as its failing example. `block-files`, `component-names`, `atom-names`, `pattern-keys`, `internals`, `boundaries`, the three doc-law examples, `@beep/shared-domain`, `@beep/law-practice-domain` and `@beep/lint-rules` describe the registry. Citations of rewritten lines in `model-file-folder.ts`, `oxlint-sources.ts` and the shared ids moved. |
| #4059 | `a270f17b19a` | Orders foundation and drivers in `fallow:boundaries`. A foundation package may depend only on foundation packages, and a drivers package only on foundation and drivers packages. Only runtime, peer and optional dependencies are read, so test tooling stays allowed. | `fallow:boundaries` records `pr-4059`. The `boundaries` failing example, a foundation package importing `@beep/git`, is now refused, so a tooling import of `@beep/git`, which still passes, replaces it. `@beep/anthropic`, `@beep/shared-domain`, `@beep/alchemy-vercel` and `@beep/test-runner` describe the family rule. Fallow citations moved by 1 or 2 lines. No status changes. |
| #4060 | `1b65f9b131b` | Extends `oxlint:beep/model-role-exports` to what an `.aggregate.ts` or `.decision.ts` file holds: one Aggregate or Decision, a Rejection only beside it, no `Context.Service` port and none of 13 incompatible blocks such as View, Query and Model. | `model-role-exports` records `pr-4060`. `.aggregate.ts`, `.decision.ts`, `.port.ts`, `.rejection.ts`, `.view.ts`, `.stream.ts`, `.handlers.ts` and `block-files` describe the new refusals and cite their fixtures. No status changes. |
| #4061 | `e8b293c1f9b` | Adds `oxlint:beep/no-inline-suppression`. Oxlint and ESLint disables of any form, `@ts-ignore` and `@ts-nocheck` are refused at error in TS and JS files, tests, UI code and the 31 legacy warn paths included. 18 inherited entries in 12 files pass, each one rule on one target line, and generated files are off. `@ts-expect-error` stays allowed. The documentation standard states the ban. | New check `oxlint:beep/no-inline-suppression`, which 60 rows now list. `silenced`, `collections`, `deprecated-apis`, the documentation and deprecated-apis standards and 32 workspaces depend on it: their gaps leave only fallow-ignore and the other non-lint forms to the comment grammar, and seven workspaces record their disables as inherited entries. No status changes. `oxlint.config.ts` citations moved by 1 or 2 lines and `documentation.md` citations by 7. |

Three columns keep the two revisions apart:

- `checks.tsv` `landed` is `4046-or-earlier`, or the pull request that added the check. `changed_after_4046` names a later pull request that changed what the check refuses. A change of formatting or one added registration line does not count.
- `status_at_4046` in the four inventory tables is the status at `ca2f27623f5`. `beep_status` is the status at main.
- `after_4046` lists checks from `beep_checks` that landed or changed after #4046 and that the row depends on. A row whose status changed must name one.

Rows whose status changed after #4046:

| Table | Row | At #4046 | At main | Because of |
| --- | --- | --- | --- | --- |
| laws | `internals` | gap | partial | test-harness:github-commands-public-leaves |
| laws | `module-folders` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.schema.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.read.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.payload.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.catalog.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.contract.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.rejection.ts` | gap | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.state.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.transition.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.union.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.sealed.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.rules.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.aggregate.ts` | gap | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.decision.ts` | gap | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.reference.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.context.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.model.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.middleware.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.api.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.view.ts` | gap | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.query.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.stream.ts` | gap | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.projection.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.policy.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.saga.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.rewrite.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.compaction.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.external.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.port.ts` | in-flight | partial | oxlint:beep/model-file-folder, oxlint:beep/model-role-exports |
| kinds | `.ports.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.handler.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.handlers.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.memory.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.adapter.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.http.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.test-layer.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.host.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.cron.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.singleton.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.cli.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.toolkit.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.mcp.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.route.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.config.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.screen.tsx` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.atoms.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.runtime.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.form.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.service.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.errors.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.layer.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.main.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.stack.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.data.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.vocab.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.metrics.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.component.tsx` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.hook.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.browser.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.check.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.task.ts` | gap | partial | oxlint:beep/model-file-folder |
| kinds | `.fixture.ts` | gap | partial | oxlint:beep/model-file-folder |

56 more rows cite a check that landed or changed after #4046 without changing status: `block-files`, `boundaries`, `collections`, `comment-paths`, `deprecated-apis`, `hazards`, `identity`, `provenance`, `silenced`, `docs/standards/deprecated-apis.md`, `docs/standards/documentation.md`, `docs/standards/imports.md`, `docs/standards/internals.md`, `docs/standards/new-packages.md`, `.id.ts`, `.value.ts`, `.command.ts`, `.event.ts`, `apps/beep-effect-web`, `apps/oip-web`, `apps/practice-kg-mcp`, `apps/practice-service`, `packages/drivers/anthropic`, `packages/drivers/commands`, `packages/drivers/duckdb`, `packages/drivers/git`, `packages/drivers/github`, `packages/drivers/github-actions`, `packages/drivers/hubspot`, `packages/drivers/libpff`, `packages/drivers/m365`, `packages/drivers/m365-mcp`, `packages/drivers/occt`, `packages/drivers/pdf-tools`, `packages/drivers/pglite`, `packages/drivers/sanity`, `packages/drivers/sqlite`, `packages/drivers/uspto`, `packages/foundation/capability/chalk`, `packages/foundation/capability/cli-kit`, `packages/foundation/capability/file-processing`, `packages/foundation/capability/observability`, `packages/foundation/capability/xdg`, `packages/foundation/modeling/github-commands`, `packages/foundation/modeling/jsonc`, `packages/foundation/modeling/jsonl`, `packages/foundation/modeling/skill-contract`, `packages/foundation/modeling/text`, `packages/foundation/ui-system/ui`, `packages/law-practice/domain`, `packages/law-practice/server`, `packages/shared/domain`, `packages/tooling/library/alchemy-vercel`, `packages/tooling/policy-pack/lint-rules`, `packages/tooling/test-kit/test-runner`, `packages/tooling/tool/cli`.

## Files

| File | Rows | Key |
| --- | --- | --- |
| [checks.tsv](checks.tsv) | 215 | `check_id`, written `<surface>:<name>` |
| [laws.tsv](laws.tsv) | 111 | reference law name |
| [standards.tsv](standards.tsv) | 41 | reference standard path |
| [kinds.tsv](kinds.tsv) | 67 | reference file ending |
| [workspaces.tsv](workspaces.tsv) | 65 | baseline workspace path |

Every file is tab separated with one header line. No cell is empty: `—` means not applicable. Check lists are separated by `, ` and path lists by `; `.

### checks.tsv

One row per thing in Beep that refuses a change: an oxlint rule or configured rule family, a compiler setting, a CLI command, a CI lane, a hook, a Fallow analysis, a test that guards a repository invariant, a generator or a third-party tool.

| Column | Meaning |
| --- | --- |
| `check_id` | `<surface>:<name>`. The surfaces are `oxlint` (a rule of the `beep` plugin; `oxlint:beep-docs/` for the documentation plugin), `oxlint-config` (a built-in rule or family as configured), `compiler`, `cli`, `ci`, `hook`, `fallow`, `test-harness`, `generator` and `tool` |
| `surface` | The surface named in the id |
| `landed` | `4046-or-earlier`, or `pr-<n>` for a check added after #4046 |
| `changed_after_4046` | `pr-<n>` list of later pull requests that changed what it refuses, or `—` |
| `invocation` | How it runs |
| `refuses` | What change it refuses |
| `scope` | The files or workspaces it reads |
| `severity` | Whether it blocks, where, and through which required context |
| `source` | The file that defines it, at main |
| `tests` | The tests that prove it refuses, or `none` |
| `owner` | The workspace or root file that owns it |
| `ci_lane` | The hosted job or local hook that runs it |
| `allowances` | Exemptions, baselines and downgrades it carries today |

### laws.tsv, standards.tsv and kinds.tsv

| Column | Meaning |
| --- | --- |
| `law`, `standard`, `ending` | The reference key |
| `area` (laws) | The reference area |
| `title`, `beep_counterpart` (standards) | The reference title and the Beep document that covers the same ground, or `—` |
| `reference_layers`, `beep_src_files`, `beep_test_files`, `beep_meaning` (kinds) | Where the reference allows the kind, how many Beep source and test files end with it at main, and what the ending means in Beep |
| `reference_reach` | The reach the reference records: which repositories it is offered to |
| `beep_status` | Status at main, below |
| `status_at_4046` | Status at `ca2f27623f5` |
| `beep_checks` | Ids from checks.tsv that enforce the row, wholly or in part |
| `after_4046` | The subset of `beep_checks` that landed or changed after #4046 |
| `owner` | The workspace that should own the check |
| `passing_example` | A Beep file or form that satisfies the rule |
| `failing_example` | A counterexample the check must refuse |
| `evidence` | Paths that support the row, below |
| `debt` | Current violations at main, with the command or count used |
| `gap` | What is missing between the reference rule and Beep's checks |
| `omission` | Why the row does not apply to Beep, for `omitted` rows only |
| `priority` | Priority, below |
| `plan_step` | The step of the [plan](../../PLAN.md) where the work lands |
| `basis` | The reasoning behind the status and priority |

### workspaces.tsv

| Column | Meaning |
| --- | --- |
| `workspace`, `package_name` | Baseline path and manifest name |
| `src_ts_files`, `test_ts_files`, `runtime_dependents` | Counts at main |
| `reference_layer` | The family and layer the reference would give it |
| `successor`, `successor_basis` | The proposed successor after migration, and why. These are proposals, not decisions |
| `alignment` | How far the workspace already follows the reference |
| `allowances` | Exemptions it holds in Beep's checks today |
| Other columns | As in the tables above |

Evidence paths carry a prefix that says where they were read: none for main, `4046:` for `ca2f27623f5`, `base:` for the baseline and `ref:` for the reference. A path may end with `:line` or `:start-end`.

## Status and priority

| Status | Meaning |
| --- | --- |
| `enforced` | Beep's checks refuse every counterexample the reference rule refuses, over the same scope |
| `partial` | Some check covers part of the rule or part of the scope |
| `gap` | Nothing in Beep checks it |
| `omitted` | The rule governs something Beep does not have. The `omission` cell says why |
| `in-flight` | `status_at_4046` only: the row depended on #4047, which was open then |

Every workspace is `partial`: each is reached by some checks and holds some debt.

| Priority | Meaning |
| --- | --- |
| `P1` | Must land in Establish the architecture rules or Reconcile enforcement, because later steps rely on it |
| `P2` | Lands with a migration step, where the governed files are created or moved |
| `P3` | Must hold before Prove completion and blocks no earlier step |
| `—` | The row is `enforced` or `omitted` |

## Summary

Status at main:

| Table | Rows | enforced | partial | gap | omitted |
| --- | --- | --- | --- | --- | --- |
| laws | 111 | 5 | 49 | 56 | 1 |
| standards | 41 | 1 | 25 | 9 | 6 |
| kinds | 67 | 0 | 65 | 0 | 2 |
| workspaces | 65 | 0 | 65 | 0 | 0 |

Status at `ca2f27623f5`:

| Table | Rows | enforced | partial | in-flight | gap | omitted |
| --- | --- | --- | --- | --- | --- | --- |
| laws | 111 | 5 | 47 | 0 | 58 | 1 |
| standards | 41 | 1 | 25 | 0 | 9 | 6 |
| kinds | 67 | 0 | 4 | 1 | 60 | 2 |
| workspaces | 65 | 0 | 65 | 0 | 0 | 0 |

Open rows by plan step (`P1`, `P2` and `P3` counts):

| Step | laws | standards | kinds | workspaces |
| --- | --- | --- | --- | --- |
| Establish the architecture rules | 2 P1 | 1 P1 | 4 P1 | — |
| Reconcile enforcement | 68 P1, 9 P3 | 15 P1, 1 P3 | 20 P1 | 37 P1 |
| Migrate GitHub Commands | — | — | — | — |
| Migrate remaining shared code | 1 P2, 5 P3 | 2 P2 | 4 P2 | 21 P2, 1 P3 |
| Vendor Alchemy | — | — | — | 3 P2 |
| Qualify Alchemy and implement Review | 3 P2 | 2 P2 | 17 P2 | 3 P2 |
| Migrate Matters and Intake | 1 P3 | 4 P2 | 3 P2 | — |
| Migrate UI and sites | 17 P2 | 5 P2 | 6 P2 | — |
| Prove completion | — | 5 P3 | 11 P3 | — |

checks.tsv holds 215 checks: 46 cli, 41 ci, 30 oxlint, 27 oxlint-config, 21 test-harness, 15 compiler, 14 hook, 11 tool, 9 fallow, 1 generator. 121 are cited by at least one row. The rest enforce repository mechanics that no reference row names, such as CI routing, lane wiring and merge gates.

### Enforced rows

- laws `ci-partitions`: `ci:lint`, `ci:test-unit`, `ci:test-integration`, `ci:property`
- laws `format`: `tool:oxfmt`, `ci:lint`
- laws `private-paths`: `cli:laws private-home-paths`, `tool:gitleaks`, `ci:secrets`, `hook:pre-commit-gitleaks`, `ci:repo-sanity`
- laws `sort-imports`: `oxlint-config:sort-imports`
- laws `type-imports`: `oxlint-config:import/consistent-type-specifier-style`, `oxlint-config:typescript/consistent-type-imports`, `compiler:module-syntax`
- standards `docs/standards/deprecated-apis.md`: `oxlint-config:deprecated-apis/no-deprecated`, `compiler:effect-diagnostics`, `oxlint:beep/no-inline-suppression`

### Omissions

- laws `auth-table-writes`: Beep uses no Better Auth or Drizzle: no such dependency, no auth tables and no access host. Better Auth names appear only as commented .env.example entries and CI secret names (CiOperational.service.ts:58). Matters' access means authorization over references, not an auth-table store.
- standards `docs/standards/after-confirm.md`: This is a screen of the reference product. It governs the screen shown after Confirm in the inventory import: what was imported, changed and left out, counted from stored records. Beep has no inventory import, no Confirm step and no import result screen.
- standards `docs/standards/first-screen.md`: This is a screen of the reference product. It governs the inventory import's first screen: a sample file one click away, a direct path to the review, and a Show me around tour. Beep has no import screen, sample file or review flow for a newcomer.
- standards `docs/standards/locale.md`: This is a feature of the reference product: MessageFormat 2 catalogs, a Spanish fill command, and each reader's language and time zone recorded at import Confirm. Beep ships no translated interface, message catalog or reader-language setting. oip-web is English only (lang=en, locale en_US).
- standards `docs/standards/review-screen.md`: Beep has no review screen. The attorney's queue is served over MCP on 127.0.0.1 and read in Claude Code (apps/practice-service/README.md:7), so the 1440x900, word-count and one-filled-button rules have no surface.
- standards `docs/standards/sign-in.md`: Beep has no accounts or sign-in. Both sites are public, practice-service is one firm's local service whose hub admits tailnet logins with a bearer token (README:116-117), and there is no Better Auth or D1. Hub access is covered under security.
- standards `docs/standards/tables.md`: The ref (reach own) governs Drizzle tables on D1, Better Auth tables and Alchemy-applied migrations. Beep has none: its DuckDB graph is rebuildable and made by raw DDL under a decision that rejects migrations, and gate history is a tooling SQLite store (GateHistorySqlite.ts:172).
- kinds `.table.ts`: A Drizzle integration Beep does not use: no drizzle-orm dependency, and law-practice server decision bundle-kg-store-raw-ddl-not-migrations rejects drizzle-kit for raw DDL (PracticeKg.correspondents.ts:917). Review history is local. The ref tables standard has reach own. Since #4058 model-file-folder still registers the ending for host slice packages (model-file-folder.ts:71).
- kinds `.relations.ts`: Drizzle relations of a context's tables. Beep has no drizzle-orm dependency, decision bundle-kg-store-raw-ddl-not-migrations (law-practice server) chooses raw DDL over drizzle-kit, and Review history is local. The ref tables standard has reach own. Since #4058 model-file-folder still registers the ending for host slice packages (model-file-folder.ts:72).

## Findings about Beep's checks

These came out of the check catalog. Each one is recorded on the matching checks.tsv row, and each was confirmed at main.

- `lint:oxlint` is `oxlint --quiet --disable-nested-config` (`package.json:221`). `--quiet` drops warnings and nothing denies them, so rules set to `warn` never report in CI. That covers `beep/namespace-node-imports`, `beep/no-global-process-runtime` and the `beep/no-comments` downgrade on 31 legacy paths (`oxlint.config.ts:388`). Those paths are effectively not checked for comments.
- The test ceiling for that downgrade, `PATHS_WITH_OLD_COMMENTS` in `packages/tooling/policy-pack/lint-rules/test/oxlint-rules.test.ts`, has 34 entries. Three name packages that no longer exist, so the ratchet has slack.
- The documentation rules that require content cover only `packages/tooling/*/*/src/**/*.ts` (`.oxlintrc.docs.json:42`). Elsewhere only `beep/tsdoc-syntax` runs. `beep-docs/check-tag-names` accepts `@example` and `@remarks` (`packages/tooling/policy-pack/lint-rules/src/rules/docs.ts:622`, `:693`). The ban on those tags is enforced by `lint:jsdoc-module-tags` instead.
- `beep/model-file-folder` (#4046, rewritten by #4058), `beep/model-role-exports` (#4047, widened by #4052 and #4060) and `beep/model-role-imports` (#4053, extended by #4054) refuse nothing today. Since #4058 `model-file-folder` reads every source file of the five slice layers, which at main are the 39 files of `packages/shared/domain` and `packages/law-practice/domain` (4 `.id.ts`, 15 `.model.ts`, 20 `index.ts`), and accepts all of them. No `*.command.ts`, `*.event.ts` or `*.value.ts` exists, none of the 39 files imports `@alchemy.run/domain`, and none of the 47 files `model-role-imports` reads imports a `.command` or `.event` module. The three rules guard files that are still to come.
- `docs/architecture.md:139` lists `schema`, `errors` and `rules` among the Host endings, but `model-file-folder` refuses all three in a host slice package, following the reference registry. The `.schema.ts`, `.rules.ts` and `.errors.ts` rows record the conflict; one of the two has to change before the first host slice lands.
- `oxlint-sources.ts:213` keeps the host file `packages/review/host/src/Run.command.ts` as a valid `model-role-exports` fixture, while `model-file-folder` refuses a host `.command.ts` (`oxlint-sources.ts:366`). Each rule's fixtures pass on their own, but the two disagree on what a host may hold.
- `ledgers/fallow.health.regression-baseline.jsonc:98` still names `packages/shared/domain/src/entity/EntityId.ts`, which #4058 moved to `src/values/EntityIdValue.id.ts`. The entry no longer matches a file.
- The hosted job named Lint runs only `bun run format:check`, and only on shard `lint-a` (`packages/tooling/tool/cli/src/commands/Ci/CiLane.ts:2051`). oxlint runs in Laws and Repo Sanity.
- `ledgers/branch-protection-contexts.json` requires only Gate, Secret Scanning and Security. Every other hosted job blocks only through Gate.
- The five Fallow `--advisory` lanes block only when their envelope is invalid. `ledgers/fallow.boundaries.generated.jsonc:1468` sets `boundary-violation` to `warn` while `.fallowrc.jsonc:222` sets `error`. The judgment that blocks is `beep fallow boundaries --check` in Repo Sanity.
- Two complexity exceptions in `.fallowrc.jsonc` (lines 202 and 209) say "Review by 2026-12-03". That date has passed.
- `instructions:drift`, which keeps `CLAUDE.md` a link to `AGENTS.md`, runs only in the pre-commit hook. No hosted job runs it.
- `.madgerc` exists but nothing runs madge. The cycle check is `lint:circular` (oxlint `import/no-cycle`), and it reads only the repo CLI and repo-utils source trees (`package.json:251`).
- Several CLI checks exist but no script, job or test runs them. checks.tsv marks each one in `severity`.
- Four of the 59 packages in `ledgers/coverage.regression-baseline.jsonc` sit below the coverage floor and carry follow-up notes.
- Nothing stops a package from loosening a strict compiler flag in its own `tsconfig.json`. The overlay lint guards only `tsconfig.check.json`. At main, `tsconfig.json:36` and `tsconfig.configs.json:27` set `erasableSyntaxOnly` to false, and `apps/oip-web/tsconfig.json:18` sets `allowJs`.
- The JSDoc of `beep/no-direct-process-io` describes an exemption for a server error reporter that its host operation list does not contain.

## Questions for Benjamin

The mapping raised these questions. Each one changes a row's status, debt or plan step. None is answered here. The recommended option comes first.

1. **Tooling family order** (`boundaries`). The reference lets tooling depend only on foundation and lets nothing depend on tooling. Beep has 29 runtime edges that rule refuses: 18 from tooling to tooling, 10 from tooling to drivers and 1 from an app to `@beep/mcpb-kit`. The two readers disagreed. One recommends adapting the table: tooling may use foundation, drivers and other tooling, with the app edge as one named exception. The other recommends adopting the reference rule: merge libraries that have a single consumer into the repo CLI, and move test-runner, codegen-kit, mcpb-kit and the Alchemy adapters to foundation. Leaving tooling out of family order was rejected by both. #4059 orders only foundation and drivers, so the question still stands for tooling and apps.
2. **How tests reach their own `internal/`** (`internals`). `AGENTS.md` requires `@beep` aliases. The reference requires relative paths. 150 test files import package internals by alias at main. Recommended: keep the alias rule, close all 21 open `internal` export keys and refuse reads of another package's internals.
3. **Schema checks that a lint-rules decision rejected** (`defaults`, `opaque-structs`). `packages/tooling/policy-pack/lint-rules/decisions/2026-12-25-oxlint-rules-replace-the-schema-and-test-style-checkers.md` says bare exported structs, default wrappers and default option objects are no longer refused, and it rejected porting those checks. Recommended: a superseding decision that adopts the two laws with shrinking counts.
4. **Test assertion laws** (`test-asserts` and the test half of `waits`). The same decision rejects porting them. Recommended: adopt `test-asserts` with the reference's safe autofix and a shrinking count (67 places in 29 test files), plus the rule against `Effect.sleep` in tests (14 places), and record a decision that narrows the rejection.
5. **`typeof X.Encoded` in the schema standard** (`encoded`, `schema-types`). `docs/standards/schema-first.md:36-37` prescribes `typeof Name.Encoded`, which the reference refuses outside the type line. The standard and the check must change together, and which side wins is an architecture call.
6. **English-only sites** (`locale-format`, `plural-helpers`, `schema-messages`). Recommended: record a decision that both sites serve English readers only. The three laws then become `omitted` and cite it. The alternative is a locale kit and message catalogs under Migrate UI and sites.
7. **Script exceptions** (`commands-only`). Beep tracks 27 shell, `.mjs` and `.cjs` files, including agent hooks, and `AGENTS.md` requires `scripts/cloud/bootstrap.sh`. Recommended: name `scripts/cloud/bootstrap.sh` and `.cursor/install.sh` as the only exceptions and port every agent hook to a `bun run beep` command.
8. **Docket intake without a key** (`without-a-key`). Recommended: keep entering deadlines by hand as the path without a key and add a composed-app test that intake degrades cleanly when the key is missing or refused. A second provider would need a decision to spend.
9. **File kinds under `internal/`** (kind rows). Recommended: adopt the reference rule that non-UI files under `internal/` need no kind ending. The debt counts in kinds.tsv assume it. #4058 already applies it to the five slice layers: their non-web `internal/` files are camelCase with no kind, and web `internal/` holds only `identity.ts`. Extend it to the other families when the kind check reaches them.
10. **Names of packages outside slices** (`package-names`). Recommended: keep `@beep/<name>` for foundation, drivers and apps, and add a manifest `beep` block with family and layer or kind that a check compares with the path, as the reference does. Since #4055 such a check exists only under `packages/<slice>/<layer>`.
11. **Packages with no consumers** (chalk, uspto, observability). Recommended: keep chalk and uspto until a retirement decision is recorded. For observability, which only one test support file imports, the reader recommends retiring it in Migrate remaining shared code. Retiring a package deletes it, so each needs a decision.
12. **Where `packages/shared/domain` goes**. Recommended: split it by meaning, entity and user ids to the kernel, the matter id to the matters contract and the claim lifecycle to the review domain, as the cross-slice imports decision implies. Since #4056 it is the one domain every slice layer may declare.
13. **Framework-named files**. TanStack `router.tsx` and `routes/__root.tsx`, and Next `page.tsx` and `layout.tsx`, have no kind ending. They need a named kind or a recorded exemption.
14. **The use-cases layer**. `@beep/law-practice-use-cases` has no counterpart among the reference layers. Beep's own layer table (`docs/architecture.md:118-124`, #4056) does not name it either, so no slice rule reaches it. The family and layer table must name it, or Migrate Matters and Intake must retire it.
15. **A vendored patch**. The turbo-cache `r2-pilot` workspace carries a patch to upstream Rust source, and CI runs its adapter. No row covers it. The vendoring decisions may require it to be checked or moved.

## Limits

- Successors in workspaces.tsv are proposals drawn from the reference and the goal's decisions. None of them is decided.
- Passing and failing examples were read and confirmed by a second reader, except those changed for #4055, #4056 and #4058 to #4061, which were read once. No check was run against them, apart from the two `create-package --dry-run` examples of `new-packages.md`.
- Debt counts come from `git grep` and file listings at main. Several are approximations that the row's `debt` cell marks as such. A real check will give slightly different numbers.
- Workspace counts are taken at main. The baseline workspace set is the same.
- Reference reach and layers are read from the reference's own tables, not re-derived from its source.

## Validation

The script below rebuilds every reference key set from the public reference repository and the workspace set from the baseline. It checks that each table has exactly one row per key, that every row obeys the status and priority rules above, that every cited check exists, that each check's `landed` and `changed_after_4046` agree with git history, and that every evidence, source and test path exists at the revision its prefix names. It also refuses absolute paths, home paths and mail addresses.

Run it from the beep-effect root, with `INVENTORY_IMPORT` set to a clone of the reference that contains `c80f6a18b95`:

```sh
set -eu
REF=c80f6a18b95a928b3956ee294b7ff24621d25cdf
BASE=f5b5c814efa432ef73f7f63fca1dff1943928b13
ANCHOR=ca2f27623f5afdd482a4a8a7a59634870b57eec0
MAIN=e8b293c1f9be011925c7adfbffa17ee492e0b434
INV=${INV:-goals/engineering-alignment/research/inventory}
T=$(mktemp -d)
fail=0
bad() { echo "FAIL $*"; fail=1; }

git -C "$INVENTORY_IMPORT" show "$REF:docs/map.md" > "$T/map.md"
awk '/^## /{s=$0} s=="## Laws" && /^\| `/{split($0,c,"`"); print c[2]}' "$T/map.md" | sort > "$T/ref.laws"
awk '/^## /{s=$0} s=="## Module kinds" && /^\| `/{split($0,c,"`"); print c[2]}' "$T/map.md" | sort > "$T/ref.kinds"
awk '/^## /{s=$0} s=="## Standards" && /^\| \[/{match($0,/\(standards\/[^)]*\)/); print "docs/" substr($0,RSTART+1,RLENGTH-2)}' "$T/map.md" | sort > "$T/ref.standards"
for rev in BASE MAIN; do
  eval "sha=\$$rev"
  git ls-tree -r --name-only "$sha" | grep -E '(^|/)package\.json$' > "$T/manifests"
  git show "$sha:package.json" | jq -r '.workspaces[]' | while read -r g; do
    grep -E "^$(printf '%s' "$g" | sed 's/\*/[^\/]+/')/package\.json$" "$T/manifests" || true
  done | sed 's|/package\.json$||' | sort -u > "$T/ws.$rev"
done
cp "$T/ws.BASE" "$T/ref.workspaces"
cmp -s "$T/ws.BASE" "$T/ws.MAIN" || bad "the workspace set at main differs from the baseline"

for k in laws:111 standards:41 kinds:67 workspaces:65; do
  f=${k%%:*}; n=${k##*:}
  [ "$(wc -l < "$T/ref.$f")" -eq "$n" ] || bad "reference $f has $(wc -l < "$T/ref.$f") keys, expected $n"
  tail -n +2 "$INV/$f.tsv" | cut -f1 | sort > "$T/inv.$f"
  [ -z "$(uniq -d "$T/inv.$f")" ] || bad "$f.tsv repeats $(uniq -d "$T/inv.$f" | tr '\n' ' ')"
  comm -3 "$T/ref.$f" "$T/inv.$f" | sed "s/^/FAIL $f key mismatch: /"
  [ -z "$(comm -3 "$T/ref.$f" "$T/inv.$f")" ] || fail=1
  echo "$f: $(wc -l < "$T/inv.$f") rows, $(wc -l < "$T/ref.$f") reference keys"
done

for f in checks laws standards kinds workspaces; do
  awk -F'\t' -v f="$f" 'NR==1{n=NF; next} NF!=n{print "FAIL " f ".tsv line " NR " has " NF " fields, header has " n} {for(i=1;i<=NF;i++) if($i==""){print "FAIL " f ".tsv line " NR " field " i " is empty"}}' "$INV/$f.tsv"
done | tee "$T/shape"
[ ! -s "$T/shape" ] || fail=1

tail -n +2 "$INV/checks.tsv" | cut -f1 | sort > "$T/check.ids"
[ -z "$(uniq -d "$T/check.ids")" ] || bad "checks.tsv repeats $(uniq -d "$T/check.ids" | tr '\n' ' ')"
awk -F'\t' 'NR==1{for(i=1;i<=NF;i++) c[$i]=i; next} {s=$c["source"]; sub(/;.*/,"",s); sub(/:[0-9][0-9-]*$/,"",s); print $1 "\t" $c["landed"] "\t" $c["changed_after_4046"] "\t" s}' "$INV/checks.tsv" > "$T/check.history"
while IFS="$(printf '\t')" read -r id landed changed src; do
  case "$landed" in
    4046-or-earlier) git cat-file -e "$ANCHOR:$src" 2>/dev/null || bad "$id landed by #4046 but $src is missing there" ;;
    pr-4047|pr-4048|pr-4049|pr-4050|pr-4051|pr-4052|pr-4053|pr-4054|pr-4055|pr-4056|pr-4057|pr-4058|pr-4059|pr-4060|pr-4061)
      git cat-file -e "$MAIN:$src" 2>/dev/null || bad "$id source $src missing at main"
      git log --format=%s "$ANCHOR..$MAIN" -- "$src" | grep -q "(#${landed#pr-})\$" || bad "$id says $landed but that PR did not touch $src" ;;
    *) bad "$id has landed value $landed" ;;
  esac
  [ "$changed" = "—" ] && continue
  for pr in $(printf '%s' "$changed" | tr ',' ' '); do
    git log --format=%s "$ANCHOR..$MAIN" -- "$src" | grep -q "(#${pr#pr-})\$" || bad "$id says $pr changed it but $src is untouched by it"
  done
done < "$T/check.history"
awk -F'\t' '$2!="4046-or-earlier" || $3!="—"{print $1}' "$T/check.history" | sort > "$T/check.after"

for f in laws standards kinds workspaces; do
  awk -F'\t' -v f="$f" -v steps="Establish the architecture rules|Reconcile enforcement|Migrate GitHub Commands|Migrate remaining shared code|Vendor Alchemy|Qualify Alchemy and implement Review|Migrate Matters and Intake|Migrate UI and sites|Prove completion" '
    BEGIN{split(steps,s,"|"); for(i in s) step[s[i]]=1; step["—"]=1
      split("enforced partial gap omitted",v," "); for(i in v) ok[v[i]]=1
      split("enforced partial in-flight gap omitted",w," "); for(i in w) then[w[i]]=1
      split("P1 P2 P3 —",p," "); for(i in p) pri[p[i]]=1}
    NR==1{for(i=1;i<=NF;i++) c[$i]=i; next}
    {st=$c["beep_status"]; was=$c["status_at_4046"]; id=$1
     if(!(st in ok)) print "FAIL " f " " id " status " st
     if(!(was in then)) print "FAIL " f " " id " status at #4046 " was
     if(!($c["priority"] in pri)) print "FAIL " f " " id " priority " $c["priority"]
     if(!($c["plan_step"] in step)) print "FAIL " f " " id " plan step " $c["plan_step"]
     if(st=="omitted" && ($c["omission"]=="—" || $c["priority"]!="—")) print "FAIL " f " " id " omitted without reason or with priority"
     if(st!="omitted" && $c["omission"]!="—") print "FAIL " f " " id " omission given for status " st
     if(st!="omitted" && ($c["owner"]=="—" || $c["passing_example"]=="—" || $c["failing_example"]=="—" || $c["plan_step"]=="—")) print "FAIL " f " " id " needs owner, both examples and a plan step"
     if((st=="partial" || st=="gap") && ($c["gap"]=="—" || $c["priority"]=="—")) print "FAIL " f " " id " needs a gap and a priority"
     if((st=="enforced" || st=="partial") && $c["beep_checks"]=="—") print "FAIL " f " " id " cites no check"
     pr=$c["priority"]; ps=$c["plan_step"]; early=(ps=="Establish the architecture rules" || ps=="Reconcile enforcement")
     if(pr=="P1" && !early) print "FAIL " f " " id " is P1 outside the first two steps"
     if(pr=="P2" && (early || ps=="Prove completion" || ps=="—")) print "FAIL " f " " id " is P2 outside a migration step"
     if(pr=="—" && st!="enforced" && st!="omitted") print "FAIL " f " " id " has no priority but status " st
     if(st!=was && $c["after_4046"]=="—") print "FAIL " f " " id " changed status since #4046 without naming the check"
     if($c["after_4046"]!="—"){n=split($c["after_4046"],x,", "); m=split($c["beep_checks"],y,", "); for(i=1;i<=n;i++){hit=0; for(j=1;j<=m;j++) if(x[i]==y[j]) hit=1; if(!hit) print "FAIL " f " " id " after_4046 names " x[i] " outside beep_checks"}}}' "$INV/$f.tsv"
done | tee "$T/rules"
[ ! -s "$T/rules" ] || fail=1

for f in laws standards kinds workspaces; do
  awk -F'\t' 'NR==1{for(i=1;i<=NF;i++) c[$i]=i; next} {for(k=0;k<2;k++){col=k?"after_4046":"beep_checks"; if($c[col]!="—"){n=split($c[col],x,", "); for(i=1;i<=n;i++) print col "\t" x[i]}}}' "$INV/$f.tsv"
done > "$T/cites"
cut -f2 "$T/cites" | sort -u | comm -23 - "$T/check.ids" | sed 's/^/FAIL cites unknown check /' | tee "$T/unknown"
[ ! -s "$T/unknown" ] || fail=1
awk -F'\t' '$1=="after_4046"{print $2}' "$T/cites" | sort -u | comm -23 - "$T/check.after" | sed 's/^/FAIL after_4046 names a check that neither landed nor changed after #4046: /' | tee "$T/after"
[ ! -s "$T/after" ] || fail=1

{
  awk -F'\t' 'NR==1{for(i=1;i<=NF;i++) c[$i]=i; next} {n=split($c["source"] "; " $c["tests"],x,"; "); for(i=1;i<=n;i++) if(x[i]!="none" && x[i]!="—") print "main\t" x[i]}' "$INV/checks.tsv"
  for f in laws standards kinds workspaces; do
    awk -F'\t' 'NR==1{for(i=1;i<=NF;i++) c[$i]=i; next} $c["evidence"]!="—"{n=split($c["evidence"],x,"; "); for(i=1;i<=n;i++){p=x[i]; r="main"; if(p ~ /^(4046|ref|base):/){r=substr(p,1,index(p,":")-1); p=substr(p,index(p,":")+1)} print r "\t" p}}' "$INV/$f.tsv"
  done
} | sed 's/:[0-9][0-9-]*$//' | sort -u > "$T/paths"
while IFS="$(printf '\t')" read -r rev path; do
  case "$rev" in
    main) git cat-file -e "$MAIN:$path" 2>/dev/null || bad "missing at main: $path" ;;
    4046) git cat-file -e "$ANCHOR:$path" 2>/dev/null || bad "missing at #4046: $path" ;;
    base) git cat-file -e "$BASE:$path" 2>/dev/null || bad "missing at baseline: $path" ;;
    ref) git -C "$INVENTORY_IMPORT" cat-file -e "$REF:$path" 2>/dev/null || bad "missing in reference: $path" ;;
  esac
done < "$T/paths"
echo "paths: $(wc -l < "$T/paths") distinct evidence, source and test paths checked"

if grep -nE '/[h]ome/|/[U]sers/|[~]/|[A-Za-z]:\\|@[a-z0-9.-]+\.(com|org|net)' "$INV"/*.tsv "$INV"/README.md; then bad "absolute, home or mail address found"; fi

for f in laws standards kinds workspaces; do
  for col in beep_status status_at_4046; do
    printf '%s %s:' "$f" "$col"
    tail -n +2 "$INV/$f.tsv" | awk -F'\t' -v k="$(head -1 "$INV/$f.tsv" | tr '\t' '\n' | grep -nx "$col" | cut -d: -f1)" '{n[$k]++} END{split("enforced partial in-flight gap omitted",o," "); for(i=1;i<=5;i++) if(o[i] in n) printf " %s=%d", o[i], n[o[i]]; print ""}'
  done
done
rm -rf "$T"
[ "$fail" -eq 0 ] && echo "inventory valid" || { echo "inventory invalid"; exit 1; }
```

Output at `e8b293c1f9b`:

```text
laws: 111 rows, 111 reference keys
standards: 41 rows, 41 reference keys
kinds: 67 rows, 67 reference keys
workspaces: 65 rows, 65 reference keys
paths: 1055 distinct evidence, source and test paths checked
laws beep_status: enforced=5 partial=49 gap=56 omitted=1
laws status_at_4046: enforced=5 partial=47 gap=58 omitted=1
standards beep_status: enforced=1 partial=25 gap=9 omitted=6
standards status_at_4046: enforced=1 partial=25 gap=9 omitted=6
kinds beep_status: partial=65 omitted=2
kinds status_at_4046: partial=4 in-flight=1 gap=60 omitted=2
workspaces beep_status: partial=65
workspaces status_at_4046: partial=65
inventory valid
```
