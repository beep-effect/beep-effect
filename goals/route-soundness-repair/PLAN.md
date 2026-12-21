# Route Soundness Repair Plan

## Status

Status: `in-progress`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Re-check lever status against `origin/main`; generate the goal-data consumer inventory for ROUT-03. | Statuses recorded; census input list known; no lever found landed without a decision file. |
| P1 Implement | in-progress | Land the slices below in order, each with its mutation fixture or replay. | Every SPEC acceptance criterion has a merged slice. |
| P2 Verify | pending | Run the Verification Matrix per slice; replay the route corpus after each selector change. | Fixtures red on the pre-fix tree and green after; replay shows no new skipped red. |
| P3 Yeet: PR to mergeable | pending | Publish each slice through yeet and drive it to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Slices

PR-sized, in landing order. At most three open at once (`goals/README.md`). Sizes and gates from the exploration's lever rows.

| # | Slice (PR title) | Levers | Size | Admission gate | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | `fix(ci): keep goal ops scripts, fixtures and research inputs on the code route` (landed, #3064) | ROUT-03 | S | Census test (a new goal-data consumer census test under `packages/tooling/tool/cli/test`) finds every `goals/` path a test reads, spawns or imports, or a `turbo.json` declares, and asserts each is non-docs-only; mutations of a citation ops `.py` probe, a `.ts` ops script, the frozen JSON fixture and a ciops research JSON are each selected by change-profile. Edits `CiOperational.schemas.ts` (the `ciGoalDataConsumers` rows joined into `codeRoots`), the generated patterns JSON and `ci-heavy-admission.test.ts`, and adds `goal-data-consumer-census.test.ts`; no workflow or `turbo.json` change, so it lands alone. Merge by 2026-11-16 (D8). | none; first |
| 2 | `fix(coverage): judge bare affected runs against the merge base they planned from` (landed, #3115) | COVE-02 | S | Lowered-row fixture in `quality-tasks.test.ts` fails the bare run with the self-judge line; clean tree passes | none; parallel with 1 |
| 3 | `fix(yeet): version final-check receipts by gate set; docs name the exact gates` (landed, #3177) | YEET-08 slice 1 | S | v1 receipt refused on head and ancestor-carry paths, and on the unchanged-rewrite carry #3130 added; docs-drift test over AGENTS.md, the yeet skill and the skill's gate table | none; parallel with 1-2 |
| 4 | `fix(quality): declare goal-data consumers in CoverageScope and per-package turbo.json inputs` (landed) | ROUT-03 slice 2 | S | Census asserts each path is mapped in CoverageScope and a per-package Turbo input; the four mutations turn their consumers red under `--affected`; a coverage scope fixture with only `packages/law-practice/use-cases/test/fixtures/eyecite/authority-identity-cases.json` changed includes `@beep/law-practice-server` (ROUT-09 hole); no root `turbo.json` edit; per-package `turbo.json` change, so coverage rows freeze at base and the cache-qualification baseline is re-recorded in the same PR | 1 |
| 5 | `ci: fixed coverage comparator context name` | COVE-08 | S | Route replay of context emission (docs, source, main); `ci-runner-security.test.ts` updated for the literal `Heavy / Coverage Regression` name; if PERIH-01's probe deletion landed first, delete the `legacy_coverage` output with its last consumer; workflow change, so coverage rows freeze at base; re-record the cache-policy baseline in the same PR | owns making the job name literal; whichever of COVE-08 and PERIH-01's probe-deletion slice lands second merges `main` first and deletes `legacy_coverage` |
| 6 | `fix(turbo): key test, test:property and doctest on @beep/glob#transit` | TEST-10 | S | Dry-run hash A/B with control; cache-qualification baseline re-recorded and `standards/policy-tools.fingerprint.json` resealed in the same PR; no other `turbo.json`, lockfile or workflow change in the PR | none; #3041 has merged, so re-record against main |
| 7 | `fix(ci): docs-policy job running knowledge and packet checks on documentation and goal PRs` | ROUT-02 | M | Completeness test from `turbo.json` inputs over fixed probe paths with an exclusion list; goals-only and docs-only fixtures select the docs-policy job; #2909 head replay red; the operator kept the separate job (2026-11-09), so no Repo Sanity measurement; re-record the cache-policy baseline in the same PR | 1; HOST-06 (heavy-pool-diet) |
| 8 | `feat(coverage): bind local coverage to the shared Node 22.23.4 pin; guard baseline writes; provision in bootstrap.sh` | COVE-03 | M | Wrong runtime refused with no rows; pin-drift test against check.yml; A/B within 0.001 on `@beep/acp` plus 2-4 v8 packages | none |
| 9 | `feat(coverage): classify failure rows` | COVE-04 | M | Synthetic fixtures; exit status unchanged | 8 |
| 10 | `test(ci): differential classifier test over corpus path sets` | ROUT-07 slice 1 | M | Every classifier run over corpus head path sets; each disagreement fixed or admitted by decision file; the #3030 Test Plan job's partition selector is among the classifiers compared | 1, 4; ROUT-05 (certainty-scorecard) |
| 11 | `feat(yeet): versioned obligation registry with named hosted deferrals` | YEET-08 slice 2 | M | Omitted required contexts named as hosted obligations | 3; SCHE-02 (local-proof-under-ten) |
| 12 | `ci: classify against base-ref CI patterns at every change-profile call site` | PERIH-10 | S | Widened-head fixture gives `docs_only=false`; push gives full profile; older-schema base decodes or falls back; every `beep ci change-profile` call site covered or listed as excluded with a reason; re-record the cache-policy baseline in the same PR; a heavy.yml edit, if needed, follows the SPEC two-PR @main rule | 1, 4; PERIH-11 (heavy-pool-diet) |
| 13 | `feat(yeet): commit-range plan field and should_run-gated codegen/IPC/commitlint replays` | YEET-08 slice 3 | M | Commitlint argv equals check.yml `--from/--to`; codegen and IPC planned only when `should_run` | 11 |
| 14 | `refactor(ci): RoutePlan registry consumed by change-profile, coverage and lint-policy scopes` | ROUT-07 slice 2 | L | Differential stays at zero unadmitted disagreements after each consumer migrates; no classifier removed early | 10 |

The first wave (slices 1, 2, 3) is three PRs; slice 4 opens when slice 1 merges. Slice 10 must report before
PERIH-04, YEET-02 or ROUT-01's residual land in the sibling goals (the #3030 empty-leg skips landed before this goal),
or TURB-03 if a goal adopts it (D24).

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status route-soundness-repair completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug route-soundness-repair` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Start with slice 1 the day this packet merges: it is the exploration's first vertical slice and carries the
  2026-11-16 rollback deadline (D8). If it slips past that date, land the full rollback of the docs regex first.
- Re-read each slice's surface against `origin/main` before starting it; other lanes edit `CiLane.ts`, `Tasks.ts`,
  check.yml and `turbo.json` often (#3041 merged after graduation).
- Batch workflow and `turbo.json` changes only within one lever; each such PR freezes coverage rows at base and runs
  the full matrix.
- Cross-goal waits: HOST-06 and PERIH-11 (heavy-pool-diet), ROUT-05 (certainty-scorecard), SCHE-02
  (local-proof-under-ten). Report a stalled dependency to the orchestrator session rather than working around it.
- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add route-soundness-repair --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/route-soundness-repair/GOAL.md)" -le 4000
jq . goals/route-soundness-repair/ops/manifest.json
rg -n "route-soundness-repair|GOAL.md|agentLaunchers|packetAnchorDocument" goals/route-soundness-repair
git diff --check -- goals/route-soundness-repair
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug route-soundness-repair`; add a `kind: checkpoint` file there, never edit this block._

### P0 re-checked at 5e09d90a6da; slice 1 (ROUT-03 census) lands in #3064, 2026-11-10

P0: lever statuses re-read against origin/main 5e09d90a6da after #3041, #3049, #3053, #3055 and #3056 merged. No lever of this goal had landed. Corrected stale citations: the bare coverage comparator call in `Tasks.ts` is now line 4852 (was 4838), the Repo Sanity goals-only step in check.yml is line 329 (was 330), the fourth lane-gate change-profile eval is line 1747 (was 1736); #3041 has merged, so TEST-10 rebases on its `turbo.json`. The ROUT-03 census input list is the census test's output. P1: slice 1 (ROUT-03 census and codeRoots consumer rows) lands in #3064, inside the D8 deadline; slices 2 and 3 are next in the first wave, slice 4 opens when slice 1 merges.
Source: `git log c90929b1ff1..origin/main`; the files named above at 5e09d90a6da.

Lane fix/rout-03-goal-data-census · PR #3064

Reverse: Supersede with a later checkpoint.

### Slice 2 (COVE-02): bare coverage judges against the merge base it planned from, 2026-11-10

The bare local run of bun run coverage resolves its origin/main merge base (or TURBO_SCM_BASE) to plan the affected scope. It now carries that base in the resolved coverage options as the comparison base and hands it to the ratchet comparator, which previously fell back to TURBO_SCM_BASE and, with neither set, judged every row at the working-copy floors. A fixture in quality-tasks.test.ts (merge base at 80, a dirty baseline lowering the touched row to 50, a measured 60) fails the bare run against the merge base and passes only when the planned base is dropped; it is red on the pre-fix resolver.
Source: packages/tooling/tool/cli/src/commands/Quality/Tasks.ts (resolveDefaultAffectedCoverageTaskOptions, compareRootCoverage).

Lane fix/cove-02-bare-coverage-base

Reverse: Supersede with a later checkpoint.

### Post-merge review: census covers bare-string and exploration reads; COVE-02 judges a baseless run at HEAD, 2026-11-12

A post-merge review of the slice 1 and slice 2 PRs found four gaps, all fixed in one PR. Scope call: ROUT-03 covers exploration packets as well as goal packets, because a test that reads a tracked exploration fixture is the same consumer class; the census now scans both roots. (1) The census missed bare-string reads such as the ci-runner-security test joining the repository root with the speed-loop runner-burst directory; a quoted-literal read shape now runs over test code, counts only literals that resolve to tracked files, skips classifier tables, drops a literal naming a single packet document, and lists each synthetic temp-root literal as an exclusion with its reason. (2) Tests reading the ciops s6 ABox and journal, the s4 run4-fleet corpus and the legal-ontology-landscape asset manifest stayed docs-only; four consumer rows join codeRoots for them and the runner-burst directory. (3) A bare coverage run with no origin/main merge base and TURBO_SCM_BASE unset now judges against the baseline committed at HEAD. (4) The COVE-02 fixture now asserts the withheld-lowering line, the fallback case, and a pinned comparison that passes once the package measures at its floor. Each fix is red on the code before it.
Source: post-merge review findings of 2026-11-12; goal-data-consumer-census.test.ts and quality-tasks.test.ts.

Lane fix/rout-03-census-gaps

Reverse: Supersede with a later checkpoint; to undo, drop the four new consumer rows and the fallback comparison base.

### ROUT-02 landed outside the packet: Docs Policy job and the docs-only Repo Sanity path, 2026-11-12

The operator asked on 2026-11-10 for CI to run only the checks applicable to a change, in one PR with no new packet. That PR builds ROUT-02 as D8 and the operator's 2026-11-09 answer rule it: one check.yml job (`docs-policy`, Docs Policy) plus a CiLane id. On docs_only pull requests it runs the root Turbo tasks a documentation diff can fail (`DOCS_POLICY_ROOT_TASKS` in `packages/tooling/tool/cli/src/commands/Ci/DocsPolicy.ts`) plus `knowledge doctor ci --base`. The completeness test (`packages/tooling/tool/cli/test/ci-docs-policy.test.ts`) derives the obligation from `turbo.json` inputs over every docs-classified tracked file plus synthetic probes. Every root task that matches, and every uncached root task, is either run or carries a reason in `DOCS_POLICY_EXCLUSIONS`. The job is not a required context, so Repo Sanity keeps a required documentation path: the home path law, the changeset graph and the changeset status (`beep ci lane repo-sanity --docs-only`).

The same PR tightens the docs-only classifier for ROUT-03 and ROUT-07. `ciCodeShapedPathPatterns` keeps JavaScript and TypeScript, dependency manifests and lockfiles, and tool configuration (tsconfig, .gitignore, Biome, Turbo, docgen, components.json, oxlintrc) on the code route wherever they sit. Before it, 21 JS/TS files and the goal-folder tsconfig and .gitignore files under docs roots were docs-only, while oxlint, effect-imports, config-sync, schema-first and opaque-roundtrips read them. PERIH-10 (base-ref patterns) is still open; this change only tightens.

Lane perf/ci-applicable-checks

Reverse: Revert the perf/ci-applicable-checks PR; docs-only PRs return to the full Repo Sanity lane and no hosted knowledge or packet policy.

### Census reads product and lab source path constants; ciops KPI research inputs leave docs-only, 2026-11-13

A read-only verification of the census-gap PR found the ciops KPI change-event ledger and the 2026-10-01 redacted journal snapshot under the beep-ci-operational-ontology research directory still docs-only. The kpi-reading test reads them from the real repository through path constants in apps/labs/ciops/src/kpi/Pins.ts, which the census never scanned, and its temp-root exclusion silenced the one hit the scan did produce. A consumer row now joins codeRoots for both files. The census also scans bare path constants in product and lab src code (comment lines skipped), so a src-held constant a test reads is reported. Repo tooling src stays out: its packet-path constants (route corpus, cache conformance plan, harvest ledger, cache pilot pins) are command targets its tests read from temp roots. The kpi-reading exclusion is kept for its temp-root directory hit, with the reason now naming the pinned-source scan as the route for the real reads. The pinned COVE-02 comparison now asserts an empty error report. Accepted limits, none found live: a bare literal naming one packet Markdown file stays path data, and split-segment or concatenated paths are not scanned.
Source: verification findings of 2026-11-13; goal-data-consumer-census.test.ts.

Lane fix/rout-03-src-pinned-consumers

Reverse: Supersede with a later checkpoint; to undo, drop the research consumer row and the pinned-source scan.

### YEET-08 slice 1: final-check receipts versioned by gate set, 2026-11-13

Slice 3 lands. `yeet final-check` writes `yeet-final-check/v2` receipts that record the sorted `FinalCheckGate` set as `gateSetDigest`. `finalCheckRefusal` refuses a v1 receipt or a digest mismatch and names the cause; the ancestor refresh, the unchanged-rewrite carry (#3130) and `requireFinalCheck` refuse a carried one as `receipt-gate-set-mismatch`. The digest is the canonical gate list, not a hash, so a refusal can name the added and removed gates; reordering gates keeps receipts valid. A docs-drift test ties AGENTS.md, the yeet SKILL.md and the gates-and-proof gate table to the literals, and the repo-cli test, test:property and coverage tasks take those three files as Turbo inputs. Consequence: once this merges, every open lane's v1 receipt is refused by `yeet ready` and must be replaced by re-running `yeet final-check`.

Lane claude/stoic-torvalds-00017b

Reverse: Revert the slice PR: receipts go back to yeet-final-check/v1 and lanes re-run yeet final-check once more

### PERIH-10 classifies against base-ref CI patterns; the 170 root-anchored literals are counted, 2026-11-27

`beep ci change-profile` and the heavy lane-skip read (`readHeavyLaneSkips`) now take `CiOperational.patterns.json` from the pull request's base commit (`git show <base>:<file>`), never from the head checkout. A base with no file uses the binary's compiled-in patterns. A base file that git cannot read, or that does not decode under the binary's schema, keeps every profile active. Neither case fails the job, so a pin bump whose binary expects a changed schema runs in full instead of failing its own Change Profile. A pattern edit therefore takes effect on the pull request after it merges.

**Mutation evidence.** `ci-bootstrap-parity.test.ts` commits canonical patterns at the base. The head widens `docs` to `.` and `codeRoots` to `^$`, and adds a source file. Against the previous head-checkout read the profile came out `docs_only=true`, which was the red assertion. With the base read it comes out `docs_only=false`. The same test covers four more cases:

- a base without the file classifies with the compiled-in patterns;
- a narrowed base pattern applies to a docs-only head;
- a base file that predates `lanes` keeps every lane relevant;
- an undecodable base file yields the full profile with exit 0.

A push already yields the full profile (golden `push` row).

**Call sites.** None needed a workflow edit. These call the pinned `beep` binary:

- `check.yml`: the Change Profile job, the Test Plan classification and the lane-gate evals in Coverage Regression, Professional Desktop IPC Stdio and JSDoc Ratchet;
- `heavy-admit.yml`, the documentation-only admission;
- `storybook.yml`, the lane gate.

The admission lane skips (`readHeavyLaneSkips`) run from source instead: `bun run beep ci admission` in `check.yml` and `heavy-admit.yml`, both `pull_request` workflows that check out the merge ref.

`heavy.yml` no longer calls change-profile, and `shard-overflow.yml` only consumes the `docs_only` output. One call site is excluded: the smoke run in `beep-ci-binary.yml` sets `GITHUB_EVENT_NAME=push`, which never reads patterns. `CiOperational.service.ts` is in the CI binary closure, so the change-profile half ships with the next closure-digest binary release and its reviewed pin bump (PERIH-11), and the pull request is an operator hand merge. The base read goes through `@beep/git/Git`, which grows the closure from 352 to 363 paths: the nine `@beep/git` sources plus its `package.json` and `tsconfig.json`, and nothing else. `ci-binary-closure.test.ts` pins `Git.ts` inside the closure. The admission half is live at merge. Until the pin bump merges, admission skips read the base patterns while change-profile still reads the head checkout.

**Root-anchored literals (170 rows, origin/main).**

- 143 are not reads: classifier rows, synthetic temp-tree paths, assertion messages and in-memory projects.
- 5 are real reads already declared: the claim-element fixtures and `vitest.shards.json`.
- 10 are real reads the task graph already reaches. Nine are sources in the reader's workspace dependency closure. A turbo `--affected` dry run selected `@beep/repo-cli#test` for a one-byte change to each of the nine. The tenth is repo-gate-vitest's source, which every `test` reaches through `@beep/repo-gate-vitest#transit`.
- 2 are real reads that no input declared, now declared on repo-cli's `test`, `test:property` and `coverage`. Before the declaration a dry run did not select `@beep/repo-cli#test` for either file. After it, it does.
- 10 are expected results of repository-wide scans in repo-cli tests (the property sweep, the goal-data census, the tracked `turbo.json` listing). Declaring the listed files does not make those scans sound. They move to a Repo Sanity task in the next PR of this lane.

Lane fix/route-soundness-perih-10

Reverse: Restore readCheckoutCiPatterns at the head checkout in CiOperational.service.ts and HeavyAdmission.ts, revert the parity fixture, and drop the two repo-cli inputs with a cache re-record

### ROUT-03 slice 2 declares goal-data consumers as per-package Turbo test inputs, 2026-11-27

PLAN slice 4 lands ROUT-03 slice 2, the half #3245 left open. Every goal or exploration path a package's tests read is now a `test` input in that package's own `turbo.json`: repo-cli gains the runner-burst directory and `goals/*/ops/**/*.ts`; ciops, semantica and eyecite gain test overrides for their reads; `packages/law-practice/server` and `packages/foundation/modeling/ontology` get their first `turbo.json`. The server override lists citation `ops/**` minus `ops/manifest.json`, so a packet manifest edit still selects nothing, and `packages/law-practice/use-cases/test/fixtures/**`, the ROUT-09 read. CoverageScope maps that fixture prefix to `@beep/law-practice-server`. No root `turbo.json` task changed. The same inputs are declared on every integration test task a reader package runs (`test:integration` for eyecite and ontology; `test:integration` and `test:integration:parallel` for law-practice-server): the citation ops child is read only from law-practice-server's `test/integration/**`, which its `test` script excludes, and the integration lane runs `test:integration:parallel --affected`.

The census in `goal-data-consumer-census.test.ts` now checks positively that every consumed path is matched by the inputs of each test task its reader package runs, honours `!` negations in a turbo.json, and checks the ROUT-09 fixture; `coverage-scope-goal-readers.test.ts` checks that the fixture alone selects law-practice-server. On the pre-fix turbo files the new census test lists 2,949 undeclared paths and the ROUT-09 tests fail.

Readings at this lane's head (`turbo run test --affected --dry=json`, one-path change): the frozen profile fixture selects eyecite and law-practice-server; the citation ops child selects law-practice-server; `gate-order-handoff.json` selects ciops and repo-cli; a `goals/*/ops` `.ts` script and the runner-burst script select repo-cli; the ROUT-09 fixture selects law-practice-server and use-cases; `goals/citation-extraction-engine/ops/manifest.json` selects nothing. Malforming each mutation target turns its consumer red: the frozen fixture fails eyecite `test/index.test.ts`, the ops child fails `test/integration/CitationRegexTranslatorNode.test.ts`, the handoff JSON fails ciops `test/lane-plan.test.ts`. For the `.ts` ops script, `goals-ops-typecheck.test.ts` reads only the glob keys, so a content mutation leaves it green. The content gate is Repo Sanity's `repo-sanity:goals-ops-typecheck` lane, and a type error in `goals/beep-cli-composition/ops/edge-census.ts` turns `tsrs -p goals/tsconfig.ops.json` red. The changed cache subjects are re-recorded through `docs/reports/rout-03-slice-2-cache-baseline-request-2026-11-26.json` and `docs/reports/rout-03-slice-2-integration-cache-baseline-request-2026-11-26.json`. None of the changed files is in the CI binary closure, so no pin bump follows.

Lane fix/route-soundness-rout-03-slice-2

Reverse: Revert this PR's squash commit; the six turbo.json overrides, the CoverageScope fixture prefix and the census turbo checks go, and the cache baseline returns to its previous digests.

### The repo-wide test scans run as a Repo Sanity step, not inside repo-cli's test, 2026-11-27

Four repo-cli test suites scan the whole checkout: the cross-package read census, the goal-data consumer census (ROUT-03), the live-checkout property sweep and the tracked `turbo.json` listing. A new read or property site in a package outside repo-cli's dependency closure never selected `@beep/repo-cli#test`, so the scans could not see the PR that broke them. Declaring the scanned files as repo-cli inputs would widen its cache key to the whole tree. The scans now run as the `ci:repo-sanity:repo-scans` step of Repo Sanity, uncached (`vitest run --config vitest.repo-scans.config.ts` in repo-cli). repo-cli's default `test` run excludes the same four files, so each assertion has one home.

**Selection.** Repo Sanity is required and runs on every pull request. Its full path carries the step. So does its documentation-only path, because a docs-only PR can add a `goals/` file under a directory an existing reader consumes, and the census must see it. The scans take about 11 s.

**Mutation evidence.** A property site capped with `fcRunsCapped(5)` and a test reading `goals/route-soundness-repair/README.md` were committed in `@beep/xstate`, which is outside repo-cli's dependency closure:
- change-profile classified the commit `docs_only=false`;
- a turbo `--affected` dry run selected `@beep/xstate#test` but not `@beep/repo-cli#test`;
- the Repo Sanity step went red on four assertions: three goal-data census rows and the capped-site list.

**Not moved.** Other repo-cli tests that read the checkout read files its `test` inputs already declare, such as the root `turbo.json`.

Lane fix/route-soundness-repo-scans

Reverse: Drop the ci:repo-sanity:repo-scans step from CiLane.ts and the repoScanSuites exclusion from repo-cli's vitest.config.ts, then delete vitest.repo-scans.config.ts; the four suites rejoin repo-cli's test

### Slice 8 binds coverage to Node 22.23.4, 2026-11-29

Root coverage and baseline writes check the Node executable on PATH before touching existing coverage output. The hosted producer accepts the same exact Node version for V8 invocations, and Bun invocations keep their canonical runtime and argv. The drift test reads all three check.yml coverage jobs and the overflow producer. Cloud bootstrap installs the coverage Node beside the default toolchain. The live CI binary closure excludes every changed file, so the slice requires no binary pin follow-up. Hosted A/B parity on @beep/acp plus two to four V8 packages remains the admission gate under the shared-host restriction.

Lane t3/cove-03-node-coverage-pin

Reverse: Revert the pin, guards, bootstrap provisioning and their tests together.

### Slice 9 classifies coverage failure rows, 2026-11-29

The coverage comparator reports typed diagnostics from its existing verdict rows and missing-baseline warnings. A verified off-pin runtime, missing producer partitions and unsealed planned packages are reported at their refusal sites. The comparator retains its original console output and status. Baseline drops carry no inherited attribution without a comparable base measurement. The computed CI binary closure excludes the touched coverage sources, so this slice needs no binary pin follow-up. Synthetic fixtures exercise output and status parity; hosted coverage is the release proof.

Lane t3/coverage-failure-row-classification

Reverse: Revert the diagnostic schema, service, call sites and fixtures together.

### ROUT-07 slice 2 migrates all three RoutePlan adapters, 2026-11-29

The change-profile, coverage and lint-policy adapters migrated in separate commits. The 8,321-head differential passed after each migration, preserving the verdict split and witness membership of all 65 admitted groups. The verification route classifier and lane footprints still supply the independent replay verdicts. The CI binary closure contains CiOperational.service.ts and both RoutePlanRegistry modules, so the operator hand-merges this PR and follows it with the CI binary pin PR.

Reverse: Revert the three adapter commits together to restore the prior path rules, then replay the recorded corpus.

### ROUT-07 slice 1 replays the corpus path sets, 2026-11-29

P2 verification is in progress for slice 10. The ROUT-05 capture through 2026-11-17 supplies 8,321 pull-request heads. The report in research/rout-07-classifier-differential.md records the comparison boundaries and the evidence required before a sibling narrows routing.

Reverse: Revert the slice 10 changes and restore the previous packet phase note.

### Slice 5 fixes the coverage comparison name, 2026-12-21

The reusable workflow retired its old coverage producer in #3116. Admission had set `legacy_coverage` to the string `false` ever since. The comparator and its gate report now both name `Heavy / Coverage Regression` directly. Removing the constant and resolving the two names produces the same parsed workflow as this change. A replay of the guard skips a docs PR, either individual docs signal and a cancelled run. It admits a source PR and a push to main. The check remains non-required and still gates Yeet. Historical runs retain their reader alias. Restoring the old expression makes the name and dead-output assertions fail. All 70 CI runner security tests passed on both Node and Bun with a single worker and a 90-second local timeout. The repository timeout, comparison code and coverage floors are unchanged.

Lane fix/coverage-context-name

Reverse: Revert this slice to restore the false admission output and the two conditional names together.

### TEST-10 checks the shared Vitest setup dependencies, 2026-12-21

The shared setup imports GlobPattern. Give test, test:property and doctest an explicit @beep/glob#transit dependency. Only 74 entries in each family previously reached it, although a glob edit already changed every cacheable hash. The new graph assertion failed on the original definitions and passed after the change. The dry run then reached glob for all 217 unit, 218 property and 218 doctest entries. An edit to the root README changed no hash. The reviewed baseline covers 216 packages and the root digest, including the disabled eyecite test. No cache flag or qualification changed. The source digest on main predates the six fingerprint inputs from #3787. We kept all six inputs and checked each change across the same 217 subjects. The policy fingerprint matches main and the cache audit has no findings. See [the reviewed inventory](https://github.com/beep-effect/beep-effect/blob/363814d5f7b6129f57b00699418c356b328bc08b/goals/route-soundness-repair/research/test-10-cache-review.md).

Lane fix/vitest-setup-transit

Reverse: Revert the three transit edges, the invariant and the reviewed baseline together. Regenerate the baseline against any intervening changes to the root tasks.

<!-- beep:decisions:end -->
