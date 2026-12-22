# Model-First Standard Plan

## Status

Status: `active`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Inspect source hierarchy and confirm scope. | Required facts and blockers are recorded. |
| P1 Implement | in-progress | Make the smallest changes that satisfy `SPEC.md`. | Acceptance criteria are met. |
| P2 Verify | pending | Run required checks and capture evidence. | Verification is green or blockers are documented. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## P1 Work Breakdown

In order. Each step lands through Yeet; the packet has at most three open pull requests.

1. Doctrine: amend `standards/ARCHITECTURE.md`, the decision log, the glossary and chapters `01`, `10`, `13`. One pull request, docs only. `authority-context` may begin in-memory work once it merges.
2. Scaffolder: retarget `beep architecture` to the four roles, keeping the seven-role plan available for legacy slices. Prove it by generating a throwaway context in a test.
3. Checkers: role suffix and placement, exact exports, imports between contexts, each with a baseline and a fixture.
4. Generators: handler registry and proof inventory with drift checks and outcome coverage.
5. Close: supersede `goals/slice-topology-audit`, update `AGENTS.md` and skills where they name the old shape.

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status model-first-standard completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug model-first-standard` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add model-first-standard --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/model-first-standard/GOAL.md)" -le 4000
jq . goals/model-first-standard/ops/manifest.json
rg -n "model-first-standard|GOAL.md|agentLaunchers|packetAnchorDocument" goals/model-first-standard
git diff --check -- goals/model-first-standard
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug model-first-standard`; add a `kind: checkpoint` file there, never edit this block._

### P0 done; P1 step 1, the doctrine amendment, is written, 2026-11-18

P0 read the packet, the exploration decision log D1 to D66, the brief, the map, the fifth-draft artifact and the v3-consistency-audit deferred rows; no blocker. P1 step 1 amends standards/ARCHITECTURE.md (new "Model-First Slice Topology" section, legacy banners, North Star, principles, consumption rules, CQRS, enforcement), the 2026-11-18 entry of standards/architecture/DECISIONS.md, the glossary and chapters 01, 10 and 13, as one docs-only pull request. Next: P1 step 2, retarget `bun run beep architecture` to the four roles.

Lane claude/model-first-standard-doctrine-b72d36

Reverse: Revert the doctrine pull request

### P1 step 2, the scaffolder, is built, 2026-11-18

Step 1 merged as PR #3391. Step 2 adds @beep/contract-kit (Catalog.make, waitsOnProjection, Parity.groupShape) and `bun run beep architecture create context <context> <Module>`, which writes the contract, model and host packages through the create-package shell and registration, with exact exports and the project references the tsconfig sync writes, so apply then check reports no drift. The legacy seven-role commands are unchanged and labelled legacy. packages/tooling/tool/cli/test/architecture-model-first-context.test.ts generates a throwaway notes/Note context and runs each package's own beep:check (tsrs, zero diagnostics) and beep:test (story and parity on Domain.InMemory). Deviations from research/01-scaffolder-design.md: Parity.groupShape joins the kit; `plan` has no model-first default: a bare `plan` is the legacy lab plan, model-first needs --shape model-first or an explicit --slice and --concept, and --stage or --domain-kind imply legacy; apply and check take the shape from the plan's roles. Next: P1 step 3, the checkers.

Lane claude/model-first-standard-scaffolder

Reverse: Revert the scaffolder pull request

### Resolve aliases and verify physical source ownership, 2026-12-21

Resolve package imports from the package containing each declaring file. Visit the selected exact or wildcard value and every nested alternative. Validate numeric condition keys before flattening. Decode local package URL paths once and retain the original alias in diagnostics. Share a budget of 256 operations and 65536 characters across each expansion. Check the 4096-character specifier limit before wildcard replacement. Report budget exhaustion once against the original declaring edge.

Canonicalize the checkout before workspace discovery. Check physical checkout containment and source ownership before reading or returning cached source. Traverse relative edges from the physical declaring directory. Preserve valid same-package links and linked checkout roots. Reject canonical array-index condition names throughout source and publish exports. Keep ordinary condition strings and exact numeric subpaths valid. Retain the existing role boundaries, legacy contexts and empty baselines.

The reviewed repair passes 404 focused Node cases with complete checker V8 coverage. Bun passes the prior 403 cases and the additional character-budget boundary case. Scoped compiler, lint, schema and property checks pass. Scoped catalog generation adds the three checker spans and four existing Gate spans. Parent owns the guarded main integration. Combined-tree package verification, both full runtime suites and the worker final check follow that integration. Runtime primary-export value-kind checks and step 4 generators remain outside this slice.

Reverse: Revert this alias, ownership and condition-validation batch while preserving the earlier checker fixes.

### Prefer files before directory indexes, 2026-12-21

Extensionless imports check the exact file first and then supported suffixed files. Directory indexes are fallback candidates when no file resolves. Explicit directory requests retain their intent through path and file URL normalization. Filesystem roots remain absolute. An empty checkout-relative destination becomes ./.

Intentional source replacements remain checked together. Each declared export alternative retains its own file or directory intent. Wildcards, role checks, checkout containment and transitive traversal keep their existing rules. Runtime primary-export value-kind checks remain outside this slice.

Six original regression cases failed before correction. A separate filesystem-root URL regression also failed before its guard was corrected. All 201 final cases pass on Node and pinned Bun 1.4.5. Checker V8 covers every line, statement, function and branch. Strict lint, scoped test policy, real checker, schema-derived property detector and CLI quick verification pass. Source-only metrics have no cognitive or cyclomatic ceiling violation. Independent review approves the exact package blobs. Parent owns publication and hosted proof.

Reverse: Revert this resolution-order correction while preserving the earlier checker fixes.

### Resolve filesystem spellings before architecture checks, 2026-12-21

Filesystem-absolute imports and file URLs must enter the same role, checkout-containment and transitive-closure checks as relative imports. They are not unknown external packages. Normalize valid file URLs to usable absolute destinations and then resolve them against the repository root; retain the original declaring edge and diagnostic provenance. The exact parent-directory target is outside the checkout even when it has no slash suffix.

Validate each file URL pathname through the existing typed URL and URI-component schemas before the injected Path conversion. Native Bun conversion can accept malformed percent/UTF-8 or return an empty string, so conversion alone is not validation. Reject raw or decoded NULs before filesystem access and reject empty, relative or NUL-containing conversion results. Pass the original URL to the converter once: legitimate percent escapes survive, while query and fragment contents do not participate in pathname validation. Other URI schemes retain their existing policy; no new general network/data-URL gate is added.

Thirty-eight negative regressions failed before correction while eight safe controls passed. The final suites pass all 173 cases on Node and the pinned Bun 1.4.5, including concrete BunPath, malformed UTF-8, NULs, percent-containing roots, query/fragment controls and faulty conversion outputs. Checker V8 covers 360/360 lines, 416/416 statements, 93/93 functions and 266/266 branches. Strict lint, test policy, real model-first command, SFV4 detector and CLI quick lint/typecheck pass. The independent v3 static review matches both code blobs. Source-only complexity diagnostics have no cognitive/cyclomatic ceiling violation; hosted Fallow remains separate proof. No baseline, previous assertion, bootstrap or branch-base change is included.

Reverse: Revert this filesystem-edge correction while retaining the earlier checker fixes.

### Preserve ordered export targets and required lane expectations, 2026-12-21

Export fallback arrays are traversed recursively for import closure and root purity. Publish mirrors preserve array length, fallback order and nested condition-key evaluation order; top-level subpath maps remain order-independent. Nine behavioral cases cover valid nested arrays, order/cardinality/shape changes, reversed conditions, harmless subpath reordering, hidden forbidden imports and root purity. Five new cases failed before correction. The focused suites pass all seventy-eight cases on Node and Bun. Node V8 covers 339/339 lines, 390/390 statements, 89/89 functions and 235/235 branches. Strict checker/test lint, Effect Vitest policy and CLI quick lint/typecheck pass. Source-only complexity diagnostics have no cognitive or cyclomatic ceiling violation and do not replace hosted Fallow proof.

The existing Repo Sanity goldens omitted the already-required model-first command. Both failures reproduced before updating the ordered expectations. Documentation-only paths now assert full labels and argv for both changeset-status values; standard paths assert both flag variants, exact model-first argv and shifted catalog/census positions. All 129 CI-lane tests pass without changing production lane enforcement or unrelated comments.

The original repo-cli property shard replay uses 400 runs, seed 20260708 and shard 1/2. It finishes with 932 passes and three unrelated lint-command thread-count assertion failures: the synchronous expectation derives one worker while the command reads the real host budget of three. Those three assertions pass in a child test home without a host-budget file. The control uses installed runtimes directly after an initial mise trust refusal prevented test execution; no real config, credentials or CI environment simulation changed. The parent owns hosted verification; this is not a green full-shard claim. No additional full shard was run after this attribution. Earlier partial execution was interrupted and its log is retained privately.

Baselines, coverage floors and enforcement boundaries are unchanged. Runtime primary-export value-kind assertions remain outside P1 step 3. Landing order remains doctrine #3391, scaffolder #3394, checker slice, then step 4 generators. Parent owns publication, hosted follow-through and integration.

Reverse: Revert the ordered-export correction and its fixture updates.

### P1 step 3 checker implementation and fixtures are prepared, 2026-12-21

Steps 1 and 2 landed as #3391 and #3394. Step 3 adds lint model-first, required cheap-gate registration, role and placement rules, exact export/mirror validation, workspace import closure checks, exact finding baselines and planted fixtures. Tests use the actual model-first scaffold operations and export renderer, and preserve seven-role legacy support. See research/02-checkers.md for the acceptance mapping and landing order. Package verification and committed-head final-check remain explicit handoff evidence; this checkpoint does not claim hosted verification or merge. Parent owns publication and follow-through. Next: land step 3, then implement the separate P1 step 4 generators.

Lane model-first-standard-step-3

Reverse: Revert the step 3 checker commit.

### P1 step 3 review fixes cover live foundation and every static root branch, 2026-12-21

Review of fd9cc1106a reproduced one scaffold compatibility failure and three static enforcement gaps: the real identity closure imports type-fest only for types; relative source spellings were treated as terminal; conditional exports were reduced to their first source; root purity was tied to index.ts. Nine new cases failed before the fixes while the original fourteen passed. The checker now tracks type-only edges with their declaring file, permits legal foundation type dependencies without relaxing runtime, Node, React, driver or context boundaries, resolves supported relative source spellings or fails missing edges, visits every conditional workspace target, and validates actual root export targets. Conditional root maps without a dot key are normalized before resolution, mirror comparison and root validation. Related exact and specific-pattern export denials also take precedence over broader wildcards. Thirty-two focused cases pass with the real identity, contract-kit and primitive/types sources and manifests included. Baselines remain empty and runtime primary-export value-kind checks remain outside this slice. Parent owns independent re-review and hosted follow-through.

The follow-up review reproduced both inline type-binding holes before correction. Only declaration-level import type/export type edges are erased under verbatimModuleSyntax; inline-only declarations remain runtime loads and face the existing external boundary. Import-type nodes and type-only import-equals retain their distinct classification. All twenty-four real foundation fixture files were inspected with the parser and contain no inline type-binding declarations.

Hosted review follow-up: the actual Repo Sanity command inventory now runs `lint model-first` once on both code and documentation-only paths, preserving the local cheap gate. Before patching, four cases reproduced missing hosted execution, root HTTP/MCP/route placement rejection, root-to-listed-screen failure and web-controller leakage. Host protocol surfaces may live at the root or in a Module; behavior roles retain their prior Module placement, and cluster/descriptor/composer roots retain their existing rules. The screen exception is keyed to the exact declaring screen, its owning web package and the committed allowlist. Only that edge can enter the own model from web; model-internal edges can continue after the permitted entry, while a web helper cannot inherit screen permission. A separate model-relative-closure case failed with a screen-only check and validates this provenance distinction. Independent handler/adapter, host and foreign-context checks remain unchanged. Reversal: revert the hosted follow-up commit.

The final focused proof covers forty-one checker cases and ten hosted Repo Sanity owner cases. Policy fingerprint and scoped schema-catalog checks are current with no root seal regeneration. Scoped strict lint is clean for the checker and its tests; unrelated existing CiLane comment-law warnings are preserved and attributed per the parent. A source-only Fallow diagnostic initially found cognitive complexity fourteen in the new test's nested target selection; a data table reduced it to the configured ceiling of eight. The isolated diagnostic reports no cognitive/cyclomatic ceiling violation in the three touched TypeScript files; it is not a full dependency/coverage or hosted Fallow proof.

The published-head Lint Policy red was reproduced with the exact root `lint:schema-tag-idioms` script and package `lint:laws` script from the CLI workspace. The candidate had five native collection allocations and one fixed schemaVersion field spelled with S.Literal. Scanner membership/lookup now uses Effect HashMap/HashSet, and the fixed baseline version uses S.tag (constructor default only; decoding still requires the literal). No rule exemption or baseline entry was added. The package's existing terse-effect advisories and unrelated CiLane comment warnings are attributed rather than changed. Reversal: revert the collection/tag-law follow-up commit.

Coverage follow-up adds eighteen substantive cases for command success/typed refusal, metadata and mirror errors, shared-kernel boundaries, unowned/workspace-escape paths, asset terminals, import-equals type erasure and malformed module edges, required package identities and baseline integrity. Unsupported import-type/import-equals declarations now report unresolvable edges instead of silently ending traversal. Only impossible fallback guards were simplified: String.split is nonempty, a two-segment placement path has a first segment, wildcard suffix slicing follows an existing-star guard, and ExternalModuleReference has an ImportEqualsDeclaration parent. Invalid root/partial-package paths retain defensive behavior and have tests. The extensionless-file case reproduced ENOTDIR from probing file/index.ts; directory-child candidates are now omitted for a direct file while extension substitutions remain conservative. Native collection conversion's two pipeability compiler diagnostics were corrected with explicit HashMap pipelines. No coverage floor, baseline, exemption or boundary weakening was introduced. The CLI test uses a virtual root marker and TestConsole, without mutating process cwd or environment. Parent owns inherited ontology coverage rows.

Final focused V8 proof passes sixty-nine tests (fifty-nine checker cases and ten hosted-owner cases). ModelFirst.ts covers 331/331 lines, 381/381 statements, 87/87 functions and 226/226 branches, with zero uncovered units in every metric. Strict checker/test lint and scoped Effect Vitest policy pass; the final isolated complexity diagnostic has no cognitive/cyclomatic ceiling violation. No coverage baseline or floor was changed.

Lane model-first-standard-step-3

Reverse: Revert the review-fix commit.

<!-- beep:decisions:end -->
