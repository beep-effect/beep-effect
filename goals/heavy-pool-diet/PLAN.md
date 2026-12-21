# Heavy Pool Diet Plan

## Status

Status: `active`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Re-check lever status against `origin/main` (#3041, the Test Unit layout, PERIH-10) and fix the baseline window. | Lever table in `SPEC.md` current; scorecard baseline window (or interim `bun run beep ci lane-timings` readings) recorded under `history/`. |
| P1 Implement | in-progress | Land slices 1 to 12 below in order, at most three open PRs. | Every open lever landed behind its admission gate, or stopped with a decision file. |
| P2 Verify | pending | Read the acceptance numbers from the certainty scorecard over at least 7 days of code-head PR runs after the last diet lever. | Lint Policy p95, heavy slot-min per code run, admission-to-Heavy start and the post-diet heavy-queue p95 recorded under `history/`. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state; hand the heavy-queue p95 to the operator. | Packet status and evidence are updated; a closeout reflection exists. |

## Slices

PR-sized, in landing order. "Open now" means the slice needs nothing else from this or another goal. At most
three of this packet's PRs are open at once; slices 1 to 3 are the first three.

| # | Slice (PR title) | Levers | Size | Admission gate | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | `ci: delete the dead coverage-rollout probe` | PERIH-01 slice 1 | S | In one PR: the probe step, the `legacy_integration` output and the `test-integration` job's name conditional on `legacy_integration`, and the `LEGACY_COVERAGE` env line and assertion removed; Shared rule with COVE-08: COVE-08 (route-soundness-repair) owns making the Coverage Regression job name in `.github/workflows/check.yml` a literal. PERIH-01's probe-deletion slice owns the probe step, the `legacy_integration` output, the Test Integration name conditional and the LEGACY_COVERAGE env line and assertion. The `legacy_coverage` output has one consumer on each side, so whichever of the two lands second deletes it in that PR: if the probe deletion lands first it sets `legacy_coverage` to 'false' and COVE-08 then deletes the output together with its last consumer; if COVE-08 lands first, the probe deletion removes the output outright. Whichever lands second merges `main` first. Each updates `packages/tooling/tool/cli/test/ci-runner-security.test.ts` for the lines it changes. `ci-lane.test.ts` updated as well; Coverage Regression and Test Integration report under their exact required names on a code head; on a docs head Test Integration does, and Coverage Regression (skipped there, so GitHub shows its unevaluated name expression) waits on COVE-08's literal name. Workflow PR: cache-policy baseline re-record if `cache audit` asks. | Landed (#3116, aec8dbf57bd) |
| 2 | `ci: gate binary releases on a closure projection` | PERIH-11 slice 1 (absorbs PERIH-08) | M | Closure mutation fixtures: a change inside the binary's import closure triggers a release, one outside it does not; `bun run beep ci compile-binary` sha256 unchanged for an unchanged closure. | Landed (#3145) |
| 3 | `perf(ci): run required heavy lanes first and decide heavy skips at job level` (first `heavy.yml` PR, additive under a migration name) | ORDER (D11), HOST-06 PR 1 | M | Heavy Admission emits the goals-only and Docgen decisions beside `route_skips`; route replay plus mutation fixtures (docs, goals, no-diff, unreadable base); ruleset parity ledger shows every required `Heavy / *` context reporting; Lint Policy still runs when Check is red. | Landed (#3302, f12ebdb207) |
| 4 | `test(repo-cli): pin the noResolve JSDoc inventory contract with fixtures` | LINT-01 residual | S | New merged-namespace and module-augmentation (of an imported package) fixtures; a noResolve parity assertion over the existing star-export, named re-export and overload fixtures in `jsdoc-inventory-detector-fixes.test.ts`; inventory byte parity minus `generatedAt`; one hosted JSDoc Ratchet timing recorded. | Landed (#3301, 11d8e70ed4) |
| 4b | `test(repo-cli): pay the PR C checker parity gates` | LINT-04 residual | M | S2 prefilter generated from the retired-host rows and tested against them; P55 planted fixtures; S4 findings diff; P12/P11 aliased-assertion fixture, a bounded pre/post digest over four sampled packages and the HEAD whole-repo assertion census (the whole-repo pre-#3019 digest, 814 assertions and sha 44b7c59c9033de74 in the original gate, stays open on the SPEC LINT-04 row); P28 census and a WORKSPACE_MANIFEST_WALK re-key probe; per-file coverage floors hold. | Landed (#3311, 538f2cdd54; its check errors fixed on `main` by #3318) |
| 5 | `perf(repo-cli): leave the JSDoc inventory to the required JSDoc Ratchet lane` | LINT-05 | S | Plan test: the hosted plan omits `jsdoc:inventory:check` and `jsdoc:ratchet:check` only while JSDoc Ratchet is required; seeded-red draft PR shows JSDoc Ratchet red and neither task in the Lint Policy log; identical Lint Policy findings otherwise. | Landed (#3135, 86b3bdaccc) |
| 6 | `perf(ci): pass lane_skips and retire the in-VM heavy lane gate` (second `heavy.yml` PR; slice 3 kept no migration job name, so the in-VM decision is what retires) | ORDER (D11), HOST-06 PR 2 | S | `main` resolves the slice 3 workflow; parity ledger unchanged after the retirement. | Open; slice 3 resolved on `main` (Check run 44235892259) |
| 7 | `ci: open a pin-bump PR on closure change` | PERIH-11 slice 2 | S | A closure change on `main` opens one reviewed pin-bump PR that passes its own Check; no PR for a release with an unchanged closure. | Landed (#3299, c2de80d2a0) |
| 8 | `perf(repo-cli): derive the changed-scope state width from the remaining slots` | LINT-02 slice 2 (absorbs LINT-03) | S | Plan-shape test: summed width at most `policyLint`, medium at least 2 for every profile, doctor present in both scopes with unchanged argv; then the hosted A/B for LINT-02 (at least 10 runs per arm, p50 and p95 each at least 90 s better, memory.peak under 24 GB) recorded under `history/`. | Slice 5; #3041 merged |
| 9 | `ci: bundle ci admission in the CI binary with a closure-digest fallback` | PERIH-01 slice 2 | M | Replay of recorded events (draft, label, fork, docs, push, error) through binary and source gives byte-identical `verdict`, `route_skips` and `route_receipt`; a closure-digest mismatch fixture forces the head-install fallback. | Slice 7; PERIH-10 landed by `route-soundness-repair` |
| 10 | Pin-bump PR for the admission binary (opened by slice 7's automation) | PERIH-11, PERIH-01 | S | Passes its own Check on the new pin. | Slice 9 merged and released |
| 11 | `ci: switch Admission to the pinned binary after the pin bump` | PERIH-01 slice 3 | S | Heavy Admission in `check.yml` and `heavy-admit.yml` runs the binary without the workspace install; admission-to-Heavy start read on the scorecard; tested revert in the PR body. Workflow PR: cache-policy baseline re-record. | Slice 10 |
| 12 | `chore(ci): queue-inclusive leg-width A/B harness for Test Unit` | HOST-08 | M | Hosted A/B under 1, 2 and 4+ concurrent PRs: push-to-Test-Unit p95 at most 9.5 min per run, runner-minutes beside it, no queued-job growth at the ceiling; the adopt-or-not result is a decision file. | Test Unit steady state (decision file); MEAS-04 (`certainty-scorecard`); ROUT-01 already met (landed in #3030; `hosted-setup-tax`) |

The final PR of the goal carries the scorecard readings, the `closeout` record and the reflection; it may ride with
slice 12 or follow it.

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status heavy-pool-diet completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug heavy-pool-diet` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add heavy-pool-diet --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.
- **Already landed:** LINT-01 and LINT-04 in #3019 (027664ba178); LINT-02 slice 1 in #3041 (e8c9a47971b),
  so slices 5 and 8 no longer wait on it.
- **Not blocked:** `requires: ci/certainty-scorecard` gates the acceptance numbers and the capacity hand-off,
  not slices 1 to 8. Until the scorecard reports, record interim readings with `bun run beep ci lane-timings`
  and never claim an acceptance number from them.
- **Two-PR and three-PR rules:** every `heavy.yml` change is two PRs (slices 3 and 6); every binary change is
  three (slices 9, 10, 11). Batch workflow edits where gates allow, because each workflow PR freezes coverage
  floors and needs a cache-policy baseline re-record.
- **Cross-goal waits:** slice 9 waits on PERIH-10 (`route-soundness-repair`); slice 12 waits on MEAS-04
  (`certainty-scorecard`) and the Test Unit layout owned by `ci-lane-economics` (its ROUT-01 dependency is met:
  the skips landed in #3030). Slice 1 shares `check.yml` with COVE-08 (`route-soundness-repair`) under the rule in
  slice 1: whichever lands second deletes `legacy_coverage` and merges `main` first.
- **Feeds the merge-queue candidates (D28):** HOST-06 is this goal's job-removing lever; its consumers are
  `merge-group-parity` and the gated `merge-queue-activation` in `explorations/github-merge-queue`:
  `merge-group-parity` waits on this goal (with route-soundness-repair and hosted-setup-tax) merging, and
  `merge-queue-activation` waits on `merge-group-parity`.

## Verification Commands

```sh
test "$(wc -m < goals/heavy-pool-diet/GOAL.md)" -le 4000
jq . goals/heavy-pool-diet/ops/manifest.json
rg -n "heavy-pool-diet|GOAL.md|agentLaunchers|packetAnchorDocument" goals/heavy-pool-diet
git diff --check -- goals/heavy-pool-diet
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug heavy-pool-diet`; add a `kind: checkpoint` file there, never edit this block._

### P0 lever re-check at b757bd0400f; PERIH-01 slice 1 lands before COVE-08, 2026-11-10

Lever status re-checked against origin/main b757bd0400f: #3041 merged as e8c9a47971b (LINT-02 slice 1 landed; LINT-05 and LINT-02 slice 2 unblocked), COVE-08 in route-soundness-repair has not landed, and heavy.yml@main declares neither Heavy / Coverage Regression nor Heavy / Test Integration, so the coverage-rollout probe always printed false. PERIH-01 slice 1 therefore deletes the probe, the legacy_integration output, the Test Integration name conditional and the LEGACY_COVERAGE env line and assertion, and sets legacy_coverage to the literal 'false'; COVE-08 lands second and deletes it. The Tasks.ts, check.yml and JSDoc Ratchet citations in SPEC.md, PLAN.md, README.md, research/SOURCES.md and the manifest statusNote were moved to their b757bd0400f lines. P0 stays in-progress: the interim baseline census (bun run beep ci lane-timings --window --workflow check.yml, 24 h and 12 h windows ending 2026-11-10T00:00Z) failed both times on an HTTP 502 for one run's jobs page 2, so no baseline window is recorded yet. P1 is in-progress with slice 1.

Lane claude/awesome-chaplygin-626db8

Reverse: Revert the PERIH-01 slice 1 merge commit (check.yml, the two tests, packet files) and delete this checkpoint file.

### LINT-05 slice 5: hosted Lint Policy leaves the JSDoc pair to JSDoc Ratchet, 2026-11-12

P1 slice 5 (LINT-05) drops `jsdoc:inventory:check` and `jsdoc:ratchet:check` from the hosted Lint Policy plan, full scope (`fullScopeStateTasks`) and changed scope (the medium graph), only while `standards/branch-protection-contexts.json` lists `JSDoc Ratchet` as required. That lane runs `beep ci lane jsdoc-ratchet` (inventory then ratchet) on every head Lint Policy runs on: Lint Policy (`heavy.yml` `verify`) runs only on Heavy Admission's admitted heads, admission never admits a documentation-only diff, and JSDoc Ratchet (`check.yml` `jsdoc-ratchet`) skips only documentation-only diffs. Only a hosted plan reads the snapshot. A local plan, a hosted plan without the snapshot and a hosted plan whose ruleset no longer requires the context keep the pair, so the duplicate can cost time but never coverage. The plan test in `quality-tasks.test.ts` pins all four cases and shows the pair is the only difference. Hosted proof on draft #3135: on clean head 22b29e034ac, Heavy / Lint Policy (job 131572953270, full scope) passed and JSDoc Ratchet (job 131575513753) passed. On seeded head c0f69b7127f, where commit 9ebacd64ddc lowered `packagesNeedingRemediation` in the totals baseline from 15 to 14 (reverted before merge), JSDoc Ratchet (job 131585460322) failed with `packagesNeedingRemediation: 15 > 14 (+1)` and Heavy / Lint Policy (job 131585460827, full scope, 6 steps) passed. Neither Lint Policy log names `jsdoc:inventory:check` or `jsdoc:ratchet:check`. The scorecard reading of the saving stays open. Rejected: deleting the pair from the shared task lists (a local `bun run lint` would lose the inventory) and keying on `CI` alone (the drop would outlive the required context).

Lane perf/heavy-pool-diet-lint-05

Reverse: Revert the slice 5 squash commit; the hosted Lint Policy plan then runs jsdoc:inventory:check and jsdoc:ratchet:check again.

### PERIH-01 slice 1 merged in #3116; required names proven on a code head, 2026-11-12

#3116 merged as aec8dbf57bd on 2026-11-12. Before the merge, Check run 42775621719 on code head fcbedcaa604 reported Heavy / Test Integration (success) and Heavy / Coverage Regression under their exact required names, and neither Test Integration Partitions nor Coverage Artifact Migration appeared. Coverage Regression was red on nine ratchet rows, all inherited from #3068 (87837893fd7) and identical on main at b757bd0400f and 2cadc8caa0d; the PR merged over that red under S11. A docs head only runs the new check.yml once it is on main, so no docs-head proof existed at merge time; the documentation-only PR that adds this checkpoint is that docs head, and its run is the docs-head reading. The Publish Beep CI Binary run on aec8dbf57bd failed on an HTTP 403 from gh release create after compile and smoke passed, so release beep-ci-aec8dbf57bde does not exist; later main commits published normally.

Lane docs/heavy-pool-diet-perih-01-proof · PR #3116

Reverse: Revert the #3116 squash commit aec8dbf57bd; this checkpoint then records history only.

### PERIH-01 slice 1 post-merge review fixes, 2026-11-12

The post-merge review of #3116 found four residues, all fixed here. (1) The PLAN slice 1 gate claimed both required names on a docs head; on a docs head the skipped coverage-regression job shows its unevaluated name expression, so the gate now says Test Integration is proven on both heads and the docs-head half of Coverage Regression waits on COVE-08 (route-soundness-repair). (2) docs/runbooks/ci-coverage-artifacts.md still described the deleted resolved-SHA lookup; it now says heavy.yml@main declares no Coverage Regression job and legacy_coverage is the constant 'false' until COVE-08. (3) ci-runner-security.test.ts exempted check.yml:Test Integration Partitions, a job name #3116 removed; the entry is gone and the descriptor census now fails on any exemption that matches no live job context. (4) SPEC.md and research/SOURCES.md cited check.yml by line numbers that moved; they now cite jobs and steps by name.

Lane docs/perih-01-review-fixes

Reverse: Revert this PR's squash commit; it changes only prose, citations and one test assertion.

### PERIH-11 slice 1: binary releases gated on a closure digest, 2026-11-12

PLAN slice 2 lands PERIH-11 slice 1 (absorbing PERIH-08). `bun run beep ci binary-closure` computes the static runtime import closure of `packages/tooling/tool/cli/src/bin-ci.ts` with the policy-fingerprint graph reader (a new follow-all `moduleClosure` beside the shell and command walks), adds the manifest of every workspace it reaches, the whole `src` of any reached workspace with a non-literal dynamic import, and the build inputs `bun.lock`, `.bun-version`, `bunfig.toml`, every file under `patches/`, `CiCompileBinary.ts` and `.github/workflows/beep-ci-binary.yml`, and digests the sorted listing with sha256. At 466be5b825e the closure is 345 files (341 before `patches/` joined it).

`beep-ci-binary.yml` computes that digest before compiling, compares it with the digest recorded in the `beep-linux-x64.closure.json` asset of the latest `beep-ci-*` release, and skips compile, smoke and publish on a match. Every release now carries the digest in its notes and that asset. The path list stays as a coarse prefilter and gains `bunfig.toml` and `patches/**`. A `workflow_dispatch` input `verify_reproducible` recompiles an unchanged closure and fails unless the sha256 equals the latest release's; that run is the hosted proof that an unchanged closure compiles to the same bytes.

Scope calls:
- `CiOperational.patterns.json` stays outside the closure. The binary reads the checkout's copy at run time (`changeProfilePatterns` in `CiOperational.service.ts`), and the file is a projection of the compiled-in `ciOperationalPatterns`, whose TypeScript source the closure already covers. The SPEC acceptance text does not name the file, so this is a recorded scope call, not a deviation.
- The root `package.json` is outside the closure: `bun.lock` records the resolved versions, and including the root manifest would release on every script edit. The patch files under `patches/` are inside it: `bun.lock` `patchedDependencies` records only each patch's path, so a patch edit would otherwise leave the digest unchanged while `bun install` applies different code (review finding on #3145). No patched package is reachable from `bin-ci.ts` today, so this costs a release only when a patch changes.
- The policy-fingerprint walker was generalized in place (one `moduleClosure` method, plus exported `livePolicySourceTree` and `readPolicyWorkspaces`). `bun run beep lint policy-fingerprint` reports `current`: no policy command's import closure changed, so `standards/policy-tools.fingerprint.json` needed no reseal.

The mutation fixtures are `packages/tooling/tool/cli/test/ci-binary-closure.test.ts`: edits to `CiBinary.ts`, a reached `@beep/utils` module, `bun.lock`, `.bun-version`, the workflow and a patch file move the digest; a new import edge pulls its module in; edits to a `goals/` file, `@beep/git`, an unreached repo-cli command and `CiOperational.patterns.json` leave it unchanged; the digest is independent of workspace order. The first main push after merge publishes once (no earlier release records a digest); the closure-skip reading of the next push and the reproducibility dispatch are recorded after merge.

Lane claude/jolly-hopper-9a2206 · PR #3145

Reverse: Revert the slice's squash commit; beep-ci-binary.yml then releases on its path list again and the closure command disappears.

### Baselines before d8326d5593 are not comparable (declaration-only builds), 2026-11-13

declaration-only-builds PR 2 (#3208) merged at `d8326d55935849b4bf6fd29ec4ef80327efd6af8` (2026-11-13T05:44:35Z). Library builds are now `tsrs -p tsconfig.json --emitDeclarationOnly`: no Babel step, no `babel` script key, no JavaScript in a library dist.

- Every `#build` cache entry (local, remote, CI) misses once from that commit. The first run after merging main rebuilds cold and is not a regression.
- Any wall-time, cache-size or dist-size baseline this packet recorded before that commit is not comparable with a reading after it. Re-take the baseline before reading an after-number.
- Measured by the owning goal (181 packages, serial, fastest of three): build 80.9 s to 32.9 s, dist 232.5 MB to 147.9 MB, compile unchanged (`goals/declaration-only-builds/research/2026-11-13-build-after.md`).
- A lane editing generated files (package.json scripts, the catalog, turbo.json, the policy fingerprint, the cache baseline, the check-census baseline) merges main first and re-runs the generators.

Lane chore/ci-goals-finish

Reverse: Delete this checkpoint; it records a fact about main and changes no behaviour.

### Check-lane baselines before 3e822c71c5 are not comparable (check once), 2026-11-13

declaration-only-builds PR 3 (#3242, "check once") merged at `3e822c71c5` (2026-11-13). The root Turbo `check` task now depends on the package's own `build` for declaration-only packages, and their `beep:check` runs the declaration-only build command instead of a separate no-emit check.

- Every `check` task hash misses once from that commit. The first run after merging main is cold and is not a regression.
- Build minutes now sit inside the check lane: Heavy / Check and Heavy / Build start together on separate VMs, so on a cold hash both compute the same build. A check-lane wall-time or runner-minute baseline recorded before that commit is not comparable with a reading after it. Re-take the baseline before reading an after-number.
- The cache-qualification and check-census baselines were re-recorded in that PR; a reading that compares against either must use the post-merge files.
- Measured by the owning goal on main at `d8326d55935` (182 packages, serial): own-source check 35.4 s, a warm unchanged build 19.7 s; the saving from checking once is 15.7 s serial.
- `TSRS_FAST` is a global Turbo input and part of the tsrs incremental state: record with each baseline whether it was set.
- Follow-up this makes possible, not scheduled here: folding Heavy / Build into Heavy / Check (one fewer fleet VM per run), a heavy-pool-diet slice.

Lane docs/check-lane-baseline-break

Reverse: Delete this checkpoint; it records a fact about main and changes no behaviour.

### First main closure-gate runs after #3145 failed before the digest comparison, 2026-11-13

#3145 merged as 87c4dc204c8 on 2026-11-13. The first four `Beep CI Binary` runs on main after it failed in "Compare the closure digest with the latest release" with `Missing required flag: --list` (job 131612442366 and siblings): runs 43342046581, 43342105606, 43342142443 and 43342189531, on main pushes 87c4dc204c8 through d1c7c6cb63f. `beep ci binary-closure` declared `--list` as a boolean flag without a default, so the CLI required it, and the workflow calls the command with `--out` only. Every run stopped before compile, so no release was cut and the pinned binary at `.github/actions/fetch-beep-ci/action.yml` was never affected. The two runs before #3145 (61ac4497363, f3cd33a2969) passed on the old path trigger.

These runs therefore say nothing yet about closure skips: none reached the digest comparison. #3165 gives `--list` a default of false and adds `ci-binary-closure-command.test.ts`, which runs the workflow's exact `--out`-only invocation through the registered command (red without the default, green with it). The same command with the default in place exits 0 in about 3 s and writes a 345-file closure JSON. In the same PR, `ci-binary-closure.test.ts` resolves the checkout root with `fs.realPath` inside each test, which satisfies EV010 without the inventory row #3145 added (S31). The first main push after #3165 publishes the first digest-recording release; the closure-skip reading is the main push after that whose closure is unchanged.

Lane fix/ci-binary-closure-ev010 · PR #3165

Reverse: Revert #3165's squash commit; the release workflow then fails at the closure step again and the closure test needs its EV010 inventory row back.

### LINT-01 residual: noResolve parity fixtures and whole-repo byte parity, 2026-11-13

PLAN slice 4 pays the LINT-01 gate items #3019 left unpaid. The inventory gains an internal
`JSDocInventoryProgramOptions` argument that defaults to the production `{ noResolve: true }`; it has no CLI
flag or env var. `jsdoc-inventory-noresolve-parity.test.ts` adds merged-namespace and module-augmentation
fixtures and reuses the star-export, local named re-export and overload fixtures, which now live in
`test/jsdoc-inventory-fixtures.ts`. It asserts that the inventory built with `noResolve: true` strictly equals
the inventory built with `noResolve: false`, and that both match an explicit 25-row listing. It also asserts
that the resolving program really loads the augmented package. A whole-repo run with resolution forced on
produced byte-identical jsonc and md minus `generatedAt` across 196 packages. The production wall time was
2:11 against 10:22. Digests, commands and timings are in
`history/2026-11-13-lint-01-noresolve-parity.md`. No real difference between the modes was found, so the
lever's gate holds. Namespace members are not scored as separate entries today, and the listing pins that.
The hosted JSDoc Ratchet timing goes into the same history file.

Lane test/heavy-pool-diet-noresolve-fixtures · PR #3301

Reverse: Revert this PR's squash commit; the fixtures and the parity record disappear and the inventory is unchanged.

### ORDER and HOST-06 PR 1: required lanes first, lane_skips decided in Heavy Admission, 2026-11-13

PLAN slice 3, the first of the two `heavy.yml` PRs (#3302), landed three changes.

- ORDER (ruling D11): `heavy.yml`'s Lint Policy job (`verify`) now has `needs: [check, docgen, doctest]` and an `if:` that starts with `!cancelled()`, so the three required lanes get the cap-2 `beep-ec2-heavy` pool first. Lint Policy still runs and reports when Check is red or when a needed lane skips. Build is not in `needs`.
- HOST-06 decision: `beep ci admission` publishes `lane_skips` beside `verdict`, `route_skips` and `route_receipt`. It holds the heavy lanes that the in-VM `Determine lane execution` step skips for a reason other than the route: every heavy lane on a goals-only change profile, and `docgen` on a pull request whose pinned diff has no Docgen-relevant path (an empty diff included). It reuses the change profile's pinned-diff reader and the checkout's pattern loader, which are now exported from `CiOperational.service.ts`, and states the Docgen expression once (`HEAVY_DOCGEN_RELEVANT_SOURCE`). A test pins the workflow's grep to that string. Any error falls back to no skip for that reason: a missing SHA, an unreadable base, an unreadable pattern file, or a stall.
- HOST-06 job-level skip: every lane job's `if:` also requires its id to be absent from `inputs.lane_skips` and, on pull requests, from `inputs.route_skips`. Both checks use the `contains(format(',{0},', ...), ',<id>,')` form. The route half takes effect as soon as this merges, because callers already pass `route_skips`. `check.yml` and `heavy-admit.yml` expose `lane_skips` as an admission job output but do not pass it yet.

Design call: the migration adds an input and renames no job. Every lane job keeps its literal name, so no migration job name is needed. The new `lane_skips` input defaults to empty, so existing callers keep today's behaviour, and the in-VM step stays in place unchanged as the decider for goals-only and Docgen. Slice 6 makes `check.yml` and `heavy-admit.yml` pass `lane_skips` once `main` resolves this workflow, then retires the in-VM decision.

Hosted proof can only be read after merge, because both callers run `heavy.yml@main`. A PR's own Check never runs that PR's `heavy.yml`. Three things to read after merge: push-to-start of Check, Docgen and Doctest on the cap-2 pool is no slower on the same heads; Lint Policy gives a verdict on a seeded Check red; and every required `Heavy / *` context reports on a docs head, a goals-only head and a code head. The local gate is the ruleset parity ledger in `ci-runner-security.test.ts`: every required `Heavy / *` context in `standards/branch-protection-contexts.json` maps to exactly one literal-named job. The other local gate is the mutation fixtures in `ci-heavy-admission.test.ts`: documentation-only, goals-only, an empty diff, an unreadable base, Docgen-relevant, Docgen-irrelevant, a C-quoted path, and a push event. Each fixture asserts `lane_skips` and that `verdict`, `route_skips` and `route_receipt` are unchanged.

Reverse: Revert this PR's squash commit; heavy.yml then starts Lint Policy beside the required lanes again and ignores lane_skips.

### PERIH-11: the closure digest covers tsconfig chains; dispatches run on main only, 2026-11-13

A post-merge review of #3145, #3165, #3183 and #3185 found three gaps, all fixed in one PR.

- The digest missed TypeScript configuration. When Bun bundles, it resolves `compilerOptions.paths` before `node_modules` and the exports map, and it honours emit options such as `jsx` and `verbatimModuleSyntax`. The root `tsconfig.json` carries the `@beep/*` path aliases (written by tsconfig-sync) and `tsconfig.base.json` sets `jsx` and `verbatimModuleSyntax`. So an alias or emit edit could change the binary while the digest held, and the workflow would keep a stale release. The closure now adds each reached workspace's `tsconfig.json`, every file on its relative `extends` chain, and the root `tsconfig.json`. A package-specifier `extends` resolves into `node_modules`, which `bun.lock` pins. The closure grows from 345 to 361 files. The workflow path prefilter gains the root `tsconfig.json` and `tsconfig.base.json`, so an edit to those starts the run. Including whole workspace tsconfigs, `references` included, adds little release churn: tsconfig-sync rewrites references only when a dependency changes, and the changed `package.json` already moves the digest.
- A `workflow_dispatch` from a non-default ref joined the single `beep-ci-binary` concurrency group #3185 introduced. It could take a pending main push's slot, get the main push cancelled, then skip its own job, leaving a closure change unpublished. The group is now keyed on `github.ref`.
- A `verify_reproducible` dispatch from a non-default ref skipped the whole job and showed green without comparing bytes. The job-level ref condition is now a first step that fails on any ref other than the default branch. When `verify_reproducible` is set and the closure changed, the summary says the run did not verify anything.
- Including the root `tsconfig.json` would otherwise cut byte-identical releases: on main it changed 20 times in the 14 days to 2026-11-13 (tsconfig-sync adds alias entries whenever a package is added or renamed), and `tsconfig.base.json` changed 4 times. A changed digest now leads to a compile followed by a byte comparison with the latest release's `beep-linux-x64.sha256`. When the bytes match, the workflow re-uploads `beep-linux-x64.closure.json` onto that release with `--clobber` and appends a "re-recorded" line to its notes. It cuts no new release, and the next run sees the closure as unchanged and skips the compile. This rests on the build being reproducible, which run 43353769826 showed. Rejected: digesting only the alias entries the closure resolves, which is tighter but more code and more ways to be wrong.

Lane fix/ci-binary-closure-tsconfig

Reverse: Revert this PR's squash commit; tsconfig edits then stop moving the digest and a non-main dispatch skips green again.

### PERIH-11 slice 1 read on main: unchanged closures skip, and recompile byte for byte, 2026-11-13

After #3165 (2ca2885bf09) fixed the `--list` default, the `Beep CI Binary` runs on main read as follows (closure digest, then outcome):

- 2ca2885bf09, run 43347759308: digest 40dcf6635fef; the latest release (beep-ci-61ac4497363e) recorded no digest, so it compiled and published beep-ci-2ca2885bf097, the first release that records a digest.
- ad71f5cdb67, run 43347787888: same digest 40dcf6635fef, but it also compiled and published (beep-ci-ad71f5cdb675). It overlapped run 43347759308 and listed the releases before that run had published, so it compared against beep-ci-61ac4497363e. The per-SHA concurrency group lets runs for different commits overlap; serializing them is a separate small PR.
- 3b85830d051, run 43350867866: digest 40dcf6635fef equals the recorded digest, so the job skipped compile, smoke and publish. This is the first closure skip.
- 202927595d6, run 43351886883: digest 6560e02c00f9 changed, so the job compiled and published beep-ci-202927595d64.
- 0f7a40369eb (run 43351914611) and 29ccc707fa9 (run 43352789758): digest 6560e02c00f9 unchanged, so both skipped.

Reproducibility: the `verify_reproducible` dispatch on main at 29ccc707fa9 (run 43353769826) found the closure unchanged, recompiled anyway, and matched beep-ci-202927595d64 byte for byte (sha256 98a0a2483f6e...). The release was built from 202927595d6, a different commit with the same closure, so an unchanged closure compiles to the same binary on hosted CI. PLAN slice 2's admission gate is met. The pin-bump automation is slice 7.

Lane fix/ci-binary-closure-coverage

Reverse: Records hosted readings only; revert this checkpoint file if the runs are re-read differently.

### PERIH-11 slice 2: a published release opens one reviewed pin-bump PR, 2026-11-13

PLAN slice 7 lands PERIH-11 slice 2. On every main run of `beep-ci-binary.yml` (not a `verify_reproducible` dispatch, not another ref), the job compares the newest `beep-ci-*` release with the pin in `.github/actions/fetch-beep-ci/action.yml`. When they differ, it rewrites the pin and opens or updates one pull request for review.

- The rewrite is `bun run beep ci binary-pin --tag <beep-ci-...> --sha256 <hex> [--check|--write]`, a source-CLI command beside `binary-closure` and `compile-binary`. It decodes the tag (`beep-ci-` plus 12 lowercase hex) and the digest (`@beep/schema/Sha256` `Sha256Hex`), rewrites exactly the `BEEP_CI_RELEASE_TAG` and `BEEP_CI_SHA256` values, and fails typed when the file holds none or more than one of either line. `test/ci-binary-pin.test.ts` covers the idempotent rewrite, malformed tags and digests, missing or duplicated pin lines, and the re-run case. It stays out of `bin-ci.ts`: the release job has the toolchain installed, and the binary surface would grow for a command no pre-toolchain job runs.
- The decision comes from state, not from this run's history (#3299 review, beep-reviewer P2). The first design keyed the pull-request steps on "this run published a release". A re-run after a failed pull-request step never reached them: the first attempt's release already records the run's closure digest, so the re-run takes the closure-unchanged skip path. The rewrite step now picks the newest release with the same query the closure comparison uses, downloads its `beep-linux-x64.sha256`, runs `binary-pin --write`, and reports `changed` from `git diff` on the pin file. The credential, token and pull-request steps run only on `changed == 'true'`.
- No pull request for an unchanged closure or a byte-identical recompile: neither cuts a release, so once a bump has merged the pin equals the newest release and the rewrite leaves the file byte-identical. The "Require the default branch" guard and the ref-keyed concurrency group are unchanged.
- Consequence at merge: main pins `beep-ci-a56516d6d309`, older than the newest release, so the first main run after merge opens a pin-bump pull request even though this PR's own closure change takes the re-record path. That pull request is the first live reading of the gate.
- One pin-bump pull request at a time: `peter-evans/create-pull-request` always uses the branch `ci/beep-ci-pin-bump`. A newer release force-updates that branch and refreshes the open pull request's title and body instead of opening a second one. The pull request is labelled `ready-for-heavy` and is never auto-merged.
- Credential: the knowledge-mint GitHub App (`KNOWLEDGE_MINT_APP_CLIENT_ID`, `KNOWLEDGE_MINT_APP_PRIVATE_KEY`), the same App `knowledge-baseline-mint.yml` uses to open pull requests and `catalog-regeneration.yml` and `skills-update-train.yml` use to push. Its pull requests start workflows (#3015 ran Check and Heavy), which a `github.token` pull request does not. The token is minted in the step right before the pull-request step with contents, pull-requests and issues write (issues only for the label), and only that step reads it. The job's own `permissions` did not grow. The App holds no `workflows` permission and needs none, because the pin is a composite action, not a workflow file. A fail-closed step stops the job when the App variable is missing, and the run summary always prints the four commands an agent runs to open the pull request by hand.
- `bun run beep ci binary-closure` moves on this branch only because the workflow file is a closure input (34ec6eee1b3f to fd2f159d8fc3 at the first push). `bin-ci.ts` and its imports are unchanged, so the first main run after merge should compile identical bytes and take the re-record path, cutting no release.

Still to read on main after merge: the first run re-recording rather than publishing and opening the catch-up pin-bump pull request, which must pass its own Check; after that bump merges, a push with an unchanged closure opening none; and the next real closure change opening one.

Lane ci/heavy-pool-diet-pin-bump-pr · PR #3299

Reverse: Revert this PR's squash commit; pin bumps are then hand-written again.

### LINT-04 residual: per-family parity gates paid, 2026-11-14

Slice 4b pays the LINT-04 per-family gate items #3019 never recorded; the record is `history/2026-11-13-lint-04-parity-gates.md`. No checker's output changed.

- **S2 retired-iri: paid.** Rule 1's pre-filter is generated from the retired-host rows (`retiredIriAuthorityPrefilter`), and tests pin every row, the exact findings per host in five forms and a negative fixture. Over 38,224 tracked text files the rule reports 50,603 matches with no pre-filter and behind each of the generated, hand-written and pre-#3019 pre-filters, with one digest.
- **P55 effect-imports: paid.** A planted file (import type, import-equals, dynamic import, require, an import type node, two JSDoc fences, a comment, a string) gives a byte-identical check-mode summary at HEAD and with #3019's P55 hunks reverted; the exact rows are pinned.
- **S4 effect-vitest: paid.** Repo-wide findings diff empty twice: HEAD against HEAD minus #3019's S4 hunks (3,852 files, 729 findings, one sha256) and `027664ba178^` against `027664ba178` (3,855 files, 746 findings). A 39-file committed fixture set pins the 30-row digest all four versions produce.
- **P12/P11 opaque-roundtrips: paid in part; the whole-repo digest is NOT paid and stays open.** Paid: the aliased-assertion fixture (`packages/tooling/tool/cli/test/lint-opaque-roundtrips.test.ts`), found by both versions, and a pre/post digest over four sampled packages (`foundation/modeling/html`, `drivers/m365`, `epistemic/tables`, `foundation/modeling/md`: 154 assertions, identical). Not paid: the whole-repo pre-#3019 digest. The pre-change checker reached 14 GiB after 47 minutes on the 31 GiB worker and was stopped; #3019 measured it at 21 GB, above the 8 GiB cap. It stays open on the SPEC LINT-04 lever row and acceptance item, and a run on a host with more than 21 GB free pays it. HEAD alone over the whole repo: 888 assertions, 0 diagnostics, 0 findings. #3019's 814 / 42 / `44b7c59c9033de74` cannot be reproduced because its serialization and diagnostic set are unrecorded.
- **P28 lint:laws walk: paid.** Exact census over a fixture tree (7 manifests read against 15 unpruned, depths 7 to 9, read set equal to the seal's route selection); the walk module still carries `WORKSPACE_MANIFEST_WALK`; a real Turbo probe shows a depth-8 manifest and its rename re-key the lint-laws seal.

Coverage floors are untouched.

Reverse: Revert this slice's squash commit; the fixtures and parity record disappear and no checker changes.

### PERIH-11 is paid: the first pin bump passed its own Check and merged, 2026-11-14

The first pin-bump pull request (#3326, the pin for beep-ci-00e2e35dbaee) passed its own Check with all five heavy lanes green and merged on 2026-11-14 as 76238b4c11. The next two main pushes that matched the workflow's path filter (#3331, #3332) left the closure unchanged: no compile, no release and no pull request. With the earlier readings (the first run re-recorded on a byte-identical release; a newer release updated the same pull request) the SPEC acceptance line for PERIH-11 holds and is checked. Not yet seen and named in the note: a closure change after a merged bump opening a new pull request. Readings: history/2026-11-14-perih-11-slice-2-after-the-bump.md. The pin bump was the gate on route-soundness-repair PERIH-10, which PLAN slice 9 waits on.

Lane docs/heavy-pool-diet-pin-bump-merged

Reverse: Revert this PR's squash commit; the PERIH-11 acceptance line reads unchecked again and the reading note is removed.

### PERIH-11: the second pin bump opened as a new pull request and merged; its heavy lanes ran twice, 2026-11-14

After the first bump (#3326) merged, the next closure change (#3325) published beep-ci-6d366333e222 and opened a new pull request, #3334, from the deleted-branch state. It passed its own Check and merged on 2026-11-14 as b7d3c9d99a. A main push while it was open left it alone, and a push whose pin step ran just after the merge opened nothing from a stale checkout. That closes the one case the PERIH-11 reading still listed as unseen. Found while reading: #3334 was labelled two seconds after it opened, and its five heavy lanes ran in both the Check run and the Heavy Admit run, ten heavy jobs for one head. The fix would be in check.yml or heavy-admit.yml, which this goal changes only with the CI goals driver's word; it is recorded in research/OPPORTUNITIES.md and not changed. Readings: history/2026-11-14-perih-11-slice-2-after-the-bump.md.

Lane docs/heavy-pool-diet-second-pin-bump

Reverse: Revert this PR's squash commit; the readings and the receipt are removed.

### Slice 3: the heavy lanes have not run on #3302; they run when the hold lifts, 2026-11-14

Read on 2026-11-14: #3302 never received the ready-for-heavy label (it was marked ready through the shared login, not by yeet ready), so on its heads 783685b532, 9273a1dffc and 49c2ace7d5 the Heavy call was skipped and Heavy / Check, Lint Policy, Docgen, Doctest and Build did not run. Its other hosted checks pass, and workflow-lint, the cache audit and the quick package verify pass locally. yeet ready applies the label only when every review thread is answered, and the driver's window-5-hold thread must stay unresolved, so the label is not applied by hand around it. Before any final on #3302: the driver resolves the hold, then yeet ready, then a green run of the five heavy lanes. The same gap let #3311 merge without its heavy lanes, which put the ep101 check errors on main. Slices 6 and 9 are stacked on this branch and inherit the rule.

Lane perf/heavy-pool-diet-lanes-first · PR #3302

Reverse: Apply ready-for-heavy by hand before the hold lifts if the driver wants the heavy proof early; each later push then re-runs the five lanes.

### Slices 4, 4b and 7 landed; the first pin-bump pull request is read on main, 2026-11-14

Slice 4 merged as #3301 (11d8e70ed4), slice 4b as #3311 (538f2cdd54, its check errors fixed on main by #3318) and slice 7 as #3299 (c2de80d2a0). The first main run after #3299 re-recorded the closure digest on a byte-identical release, cut no release and opened pin-bump pull request #3326; a newer release then force-updated that same pull request. Readings: history/2026-11-14-perih-11-slice-2-on-main-reading.md. Open with the driver: a pending bump is replaced on every release (21 releases on 2026-11-13), and no rule limits that. Slice 3 (#3302) and slice 6 stay held until the ci-lane-economics window-5 verdict; slice 9 waits on PERIH-10.

Lane docs/heavy-pool-diet-slice-7-readings

Reverse: Revert this PR's squash commit; the PLAN rows read Open again and the reading note is removed.

### HOST-06 PR 2: callers pass lane_skips and heavy.yml drops the in-VM lane gate, 2026-11-18

PLAN slice 6, the second of the two `heavy.yml` PRs. Slice 3 (#3302, f12ebdb207) merged on 2026-11-18 and `main` resolves it: Check run 44235892259 on f12ebdb207 called `heavy.yml@main` at f12ebdb207, started Check, Docgen, Doctest and Build together, and created Lint Policy at 04:22:15Z, the moment Docgen (the last of its `needs`) completed.

Slice 3 kept no migration job name. Its design call added the `lane_skips` input and renamed no job, so every lane job kept its literal name. The transitional surface it left was the decision, not a name: callers exposed `lane_skips` without passing it, and the in-VM `Determine lane execution` step stayed the decider for goals-only and Docgen. This slice retires that surface.

- `check.yml` and `heavy-admit.yml` pass `lane_skips: ${{ needs.admission.outputs.lane_skips }}` to `heavy.yml@main`.
- `heavy.yml` drops the `Determine lane execution` step, every `steps.lane-gate.outputs.should_run` step guard and the `Skip lane` step from the shared lane steps (`verify`, `check`, `docgen`, `doctest`, `build`). Each branch of that step is now decided at job level: `inputs.admitted` (already in every job `if`), the pull request route skip (job level since #3302), and goals-only and Docgen (Heavy Admission's `lane_skips`). On a push, the in-VM change profile was always the full profile, so it never skipped, and `decideHeavyLaneSkips` returns nothing for a push either. The behaviour is the same on every event.
- `route_receipt` and `lane_skips` stay declared on `heavy.yml`. Both callers run on `pull_request` events from the pull request's merge commit, so any run after this merges carries the new caller. A run whose workflow file predates this PR (a re-run of an old attempt, or a conflicted pull request with no fresh merge commit) still passes `route_receipt` and not `lane_skips`: removing the input would make that run invalid, and the missing `lane_skips` only makes its goals-only or Docgen-irrelevant lanes run instead of skip. That costs runner time, never a missing check.

No job is renamed or removed, so the ruleset parity ledger (`ci-runner-security.test.ts`, every required `Heavy / *` context in `standards/branch-protection-contexts.json` mapping to one literal-named job) is unchanged, and none of ruleset 10240248's 15 required contexts changes. The tests that pinned the in-VM gate now pin its absence, and both callers' `lane_skips` wiring.

Lane perf/heavy-pool-diet-retire-migration-names

Reverse: Revert this PR's squash commit: the callers stop passing lane_skips and heavy.yml decides goals-only and Docgen in the VM again

### Slice 6 landed in #3381; slices 8 to 12 remain, 2026-11-27

Slice 6 (HOST-06 PR 2: callers pass lane_skips and heavy.yml retires the in-VM lane gate) merged on 2026-11-17 as #3381 (fc49f5740a8); the PLAN row that still calls it open predates the merge. Merged slices: 1 to 7 with 4b. Remaining: 8 (changed-scope state width; no published branch), 9 to 11 (admission in the CI binary, waiting on route-soundness-repair PERIH-10), and 12 (the Test Unit leg-width A/B harness). The LINT-04 whole-repo digest from 4b is still unpaid.

Lane docs/ci-goals-catchup-11-27

Reverse: Delete this checkpoint

### LINT-02 slice 8 rechecked on current main; hosted gate remains open, 2026-12-21

Rechecked origin/main 429877dbf49b on 2026-12-21. #3041 and #3135 are ancestors; P0 remains complete in the manifest. The November 27 checkpoint supersedes stale slice-6 prose. #3732 derives total local widths but retains the fixed state width and does not supersede slice 8. The checkout has no unacknowledged P0/P1 rows or competing registered sessions. Derive state from slots remaining after two medium slots, cap it at two, and return spare slots to medium. For budgets below three, serialize medium/state/doctor. Budget one cannot satisfy medium >=2 and is explicitly excluded from that claim. Full scope and doctor argv stay unchanged. policyLint is the existing Turbo-slot budget; doctor is outside that count. Task sets, unfiltered state selection, proof base and exit handling are preserved. No qualified candidate hosted observations exist; retain draft status until >=10 runs per arm show p50/p95 each >=90 s better and memory.peak <24 GB. No savings are claimed. See history/lint-width.md for reproduction and handoff.

Reverse: Revert this slice commit to restore fixed state width one and remove the checkpoint.

<!-- beep:decisions:end -->
