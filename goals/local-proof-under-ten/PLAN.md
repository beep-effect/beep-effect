# Local Proof Under Ten Plan

## Status

Status: `active`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Confirm the lever status table in `SPEC.md` against the checkout, take the baseline from `yeet economics --fleet` and `quality scheduler status`, and record which upstream prerequisites (SCHE-09, MEAS-02, MEAS-07, PERIL-11, COVE-02, COVE-03, COVE-04) have landed. | Baseline and prerequisite state recorded as a checkpoint file; slices 1 to 3 ready to open. |
| P1 Implement | in-progress | Land the slices below in order, at most three open at once, each with its gate. | Every slice merged or recorded as held with its blocker; enforcement slices still shadow while the R2 pause holds. |
| P2 Verify | pending | Run the Verification Matrix and read the target from certainty-scorecard over 7 days. | Publish p95 at most 8 min, verify p50 at most 10 min, zero killed admitted gates, every stale-green fixture green, or the residual recorded. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status local-proof-under-ten completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug local-proof-under-ten` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add local-proof-under-ten --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.
- **Dependencies:** `requires` certainty-scorecard (`ci/certainty-scorecard`) and route-soundness-repair
  (`ci/route-soundness`). Slices 1 to 6 do not wait on them. Weights and the final-check and agent-shell
  admission wait on the scorecard's SCHE-09 retention; the WaveOrder re-seed waits on its MEAS-02 attribution
  fix; final-check lane-proof reuse and C4.2 enforcement wait on MEAS-07 and ruling 80's bar and stay shadow
  under the R2 pause. COVE-01, TEST-04 and TEST-08 wait on COVE-03 (and COVE-01 on COVE-02 and COVE-04).
- **Shared files:** `MonitorLoop.ts` is also edited by `goals/github-state-worker` and
  `goals/yeet-monitor-app-identity`; `Economics.ts` and the attempt-termination journal by certainty-scorecard's
  MEAS-02 and MEAS-03. Whichever PR lands second merges `main` first. `AGENTS.md` (PERIL-09's mergeable amendment) and
  `.claude/skills/orchestrate/SKILL.md` (PERIL-10's beep-heavy retirement) are also edited by
  main-verdict-every-commit's HOST-01 (cancel ban; Red check and Queue starved rows). The PERIL-09 PR may carry
  the one-clause cancel ban when both are ready the same day; otherwise whichever lands second merges `main`
  first. The gated `merge-queue-activation` candidate (`explorations/github-merge-queue`) will later rewrite
  the same merge doctrine; this goal lands against the doctrine as it stands and does not wait on it (D28).
- **Never edit** the `goals/time-to-certainty` packet or the archived push-first packet. The D13 pointer
  (a "Re-homed 2026-11-09" paragraph in that packet's README and a sentence in its manifest statusNote) landed
  with the graduation PR; no slice of this goal edits that packet. The re-seed writes a new handoff under this
  packet's `research/`.

## Slices

PR-sized slices in landing order. Titles are the PLAN rows' slice titles. "Open with" groups slices that may be
open together; at most three PRs are open across the packet at any time.

| # | Slice | Levers | Size | Gate before landing | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | `docs(yeet): mark merged-preview dormant` | PERIL-13 | S | Ruling D17 (given) | none |
| 2 | `fix(quality): summarize scheduler quarantine and reap aged entries` | PERIL-10 | S | Renderer and age-gate tests; archive-restore fixture; live lease count unchanged | none |
| 3 | `feat(repo-cli): admission unit schema` (AdmissionUnit, weight source and owner on tickets, leases and journal rows; tolerant decoder) | SCHE-08 | M | Mixed-version decode fixture; ciops replay 41/41; new fields written only behind the protocol gate | none for the schema; journal fields read SCHE-09 once it lands |
| 4 | `docs: retire the beep-heavy rule from the orchestrate skill and runbook` | PERIL-10 | S | None beyond review | slice 2 |
| 5 | `fix(yeet): reuse a live readiness monitor on monitor --until-ready --detach` | PERIL-02 | S | Same PR and argv yield one job; stricter argv not reused; dead runner skipped; `ReadyGate.ts:565` fixed | none |
| 6 | `refactor(repo-cli): scheduler Context.Service facade; Cache commands use their own work kind` | SCHE-08 | M | Cache sites stop borrowing `review-fix`; existing scheduler suites green on Node and Bun | slice 3 |
| 7 | `feat(yeet): patch-id-preserving review-window anchor` (with the AGENTS.md mergeable amendment) | PERIL-09 | M | Replay fixtures: clean merge keeps, conflict touching PR lines re-arms, unknown identity re-arms | none |
| 8 | `perf(yeet): back off the readiness monitor in push-blocked states` (wake on a local ref change; the yeet skill budgeting rule) | PERIL-03, D16 | M | TestClock mutation fixtures; dirty-file re-edit still flags stale gates; then the 7-day A/B | slice 5; github-budget-ledger's reserve signal for the skill rule |
| 9 | `perf(yeet): record force reason; shadow narrowed force` | TURB-05 | S | Shadow receipts with a per-package installed-tree digest; patch-only commits forced; no enforcement (D14) | none |
| 10 | `feat(repo-cli): sample anon/file per unit` | SCHE-07 | S | Two-week shadow with zero undercharges, raise-only | slice 3, SCHE-09 |
| 11 | `feat(ciops): model backfill and fairness` | SCHE-06 | M | Property laws under adversarial streams in `apps/labs/ciops` | slice 3, SCHE-09 |
| 12 | `feat(repo-cli): backfill in selfMayAttempt` | SCHE-06 | M | A/B on tail waits | slice 11 |
| 13a | `feat(repo-cli): CPU admission term behind an off cpu key` (budget `agent_pool_cpus`, `AdmissionCpuPolicy`, `cpuSlots` on units, the `selfMayAttempt` conjunct, light tickets past a CPU-blocked head, `shadow`) | SCHE-02 | M | Absent-pool decode; two of three 10-CPU checks admitted from their unshared plans; light ticket passes only a CPU-blocked head with memory for both; mixed-version decode with the key on; shadow would-wait rows | slices 3, 6, 12 |
| 13 | `feat(yeet): admit final-check gates per step` (with the journald kill census) | SCHE-02 | M | Late failure, killed producer, mid-run mutation, nested capability and mixed-version fixtures; A/B with the kill census | slices 6, 10, 12, 13a |
| 14 | `feat(quality): admit root quality tasks (agent-shell check, coverage, test, docgen) with an inherited capability; widths split over live admitted leases` | SCHE-02 | L | Nested capability does not deadlock; zero kills of admitted gates in the A/B; no-budget host plans today's widths; the `cpu` key goes `on` only after slice 16 | slices 13, 13a |
| 15 | `feat(repo-cli): resizable admission lease (shadow)` | SCHE-01 | L | Lifecycle and hold-and-wait fixtures; shadow bar on per-wave peaks | slices 10, 12, SCHE-09 |
| 16 | `feat(repo-cli): typed AdmissionBackpressure` | SCHE-05 | M | Pure-fold fixtures; push-to-hosted only at 600 s or later | slice 3, SCHE-09 |
| 17 | `chore(quality): runtime-obligation census for the Bun replay` | TEST-04 | S | Census equals the coverage census for every package whose Bun replay is dropped | COVE-03 |
| 18 | `feat(yeet): verify runs hosted partitions as admitted units (shadow)` | TEST-04 | L | Shadow parity on at least 10 heads (3 LPS-affected) | slices 15, 17, COVE-03 |
| 19 | `feat(yeet): local coverage join with run identity` | TEST-04 | M | A/B including queue time: p95 under 10 min, no deadline reds | slice 18 |
| 20 | `feat(repo-cli): direct-owner coverage scope with long-pole deferral` (publish step and the push-first amendment record) | COVE-01 | M | Byte-identical rows on Node 22.23.4; cheap-gates p95 not raised, at most 2 min added | COVE-02, COVE-03, COVE-04, slice 13 |
| 21 | `perf(yeet): final-check cheap-gates lane-proof shadow with pinned base` (receipt-grain fixture) | YEET-05 | S | Hits above 0, zero disagreements; tracked, untracked and moved-main misses; changeset-status excluded | MEAS-07 |
| 22 | `feat(yeet): enforce ProofLedger reuse for cheap-tier lanes` (shadow while the R2 pause holds) | YEET-06 | M | C5 fixtures on the flip HEAD; 0 malformed rows; narrowed receipts rejected; ruling 80 bar from ruling 83's instant; the flip keeps ruling 82's root-input lock (#2625) green, then deletes LaneProofReuse.ts and lane-proofs.json with a retirement receipt and re-runs the economics close, with YEET-05's shadow moved onto ProofLedger | slice 21 |
| 23 | `perf(yeet): file-scope effect-imports at publish with escalation and receipt grain` | YEET-02 | M | Route replay at 100% recall on the escalation list; grain fixture refused by slices 21 and 22 | slices 21, 22; ROUT-07 (LINT-01, LINT-04 landed in #3019) |
| 24 | `chore(yeet): re-seed the gate-order seed` (new handoff under this packet) | YEET-07 | S | Trace replay preserving first-red identity on a post-MEAS-02 snapshot | MEAS-02 |
| 25 | `feat(cache): attribute first-cold decisions` | TURB-10 | S | Same-head hashes across hosts; attribution only (D14) | PERIL-11 fleet roots |
| 26 | `feat(repo-cli): beep test related advisory lane` | TEST-08 | M | None for advisory use | TEST-10, COVE-03 |

Open with: slices 1, 2 and 3 first; then 4, 5 and 6 as those merge; 7 to 9 next. Slices 10 onward open as
their upstream prerequisites land, three at a time, scheduler slices before coverage and reuse slices.

## Verification Commands

```sh
test "$(wc -m < goals/local-proof-under-ten/GOAL.md)" -le 4000
jq . goals/local-proof-under-ten/ops/manifest.json
rg -n "local-proof-under-ten|GOAL.md|agentLaunchers|packetAnchorDocument" goals/local-proof-under-ten
git diff --check -- goals/local-proof-under-ten
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug local-proof-under-ten`; add a `kind: checkpoint` file there, never edit this block._

### P0 baseline: fleet economics, scheduler status and open prerequisites, 2026-11-10

P0 baseline, taken 2026-11-10 against `origin/main` `b757bd0400f`.

`bun run beep yeet economics --fleet` (yeet-economics/v2, window 2026-08-04 to 2026-11-10, 341 journals, 0 unreadable): 2606 attempts (failure 1324, success 901, unknown 381). Wrapper lanes 316.06 h measured; `full:01-pre-push` 529 runs, p50 15.6 min, p95 39.8 min (49.67%); `full:00-cheap-gates` 551 runs, p50 3.7 min, p95 10.0 min; `full:02-ci-parity` (the merged-preview step) 27 runs, p50 21.6 min, p95 46.1 min, last started 2026-10-05. Red to green (M1, comparable24h) 277 episodes, p50 35.4 min, p95 5.59 h. Terminations (M5): 2620 starts, 18 without a terminal row; interrupted 244, lease-eviction 5, owner-dead 5.

`bun run beep quality scheduler status`: capacity 3/5 tokens (MemAvailable 38.8 GiB), one live `full-proof(3)` lease, 2068 quarantine lines printed one per entry (PERIL-10's target). The admission journal holds 600 rows from 2026-11-08 to 2026-11-10 with zero `merged-preview` grants; `admissionTokenWeight("merged-preview")` is 5.

Upstream prerequisites, all still open on `origin/main`: SCHE-09, MEAS-02 and MEAS-07 (certainty-scorecard); PERIL-11 (certainty-scorecard); COVE-02, COVE-03 and COVE-04 (route-soundness-repair). Slices 1 to 3 do not wait on them; slice 1 (PERIL-13) lands in this PR.

Lane claude/adoring-payne-d7ed34

Reverse: Delete this checkpoint file and re-run goals decisions write; the baseline is a measurement, not a change.

### Slice 2 (PERIL-10): quarantine summary line and aged-entry archive, 2026-11-12

Slice 2 lands PERIL-10's code half. `quality scheduler status` prints the quarantine as one line (count, oldest age read from the `.<nowMillis>` suffix, archive directory); `--json` keeps every path. The scheduler's reap pass (`repairDeadAdmissionState`, run by admission attempts and `quality scheduler reap --apply`) moves quarantine entries older than 7 days into `<admission root>/quarantine-archive` under an exclusive claims lock, never overwriting and never deleting (ruling D17: archive first, retire nothing). The status snapshot stays read-only, and leases, tickets and reap claims are never touched; the archive's only write in `claims/` is its own lock, `claims/quarantine-archive.lock`. A needed entry is restored by moving it into its live directory with the suffix stripped; moving it back into `quarantine/` is re-archived by the next reap (review fix, 2026-11-13). The beep-heavy retirement in the orchestrate skill stays open as slice 4.

Prerequisite drift recorded on 2026-11-12: COVE-02 landed in #3115, MEAS-01 with MEAS-04 in #3118; SCHE-09, MEAS-02 and MEAS-07 are still open. The PLAN's HOST-01 co-carry note is moot because HOST-01 part a landed alone in #3111. #3130 (goal yeet-async-merge-and-stacks, merged 2026-11-12) adds `Yeet/internal/PatchIdentity.ts` and a head-move classifier that carries the review window across GitHub-made unchanged rewrites (cascade, restack) and fails closed on merges, so PERIL-09 (keep the anchor across a diff-preserving merge of main) remains open and should build on that classifier.

Lane fix/peril-10-quarantine-summary

Reverse: Revert the slice 2 PR; restore any needed archived entry by moving it from <admission root>/quarantine-archive into its live directory (leases/ or queue/) with the .<nowMillis> suffix stripped.

### Baselines before d8326d5593 are not comparable (declaration-only builds), 2026-11-13

declaration-only-builds PR 2 (#3208) merged at `d8326d55935849b4bf6fd29ec4ef80327efd6af8` (2026-11-13T05:44:35Z). Library builds are now `tsrs -p tsconfig.json --emitDeclarationOnly`: no Babel step, no `babel` script key, no JavaScript in a library dist.

- Every `#build` cache entry (local, remote, CI) misses once from that commit. The first run after merging main rebuilds cold and is not a regression.
- Any wall-time, cache-size or dist-size baseline this packet recorded before that commit is not comparable with a reading after it. Re-take the baseline before reading an after-number.
- Measured by the owning goal (181 packages, serial, fastest of three): build 80.9 s to 32.9 s, dist 232.5 MB to 147.9 MB, compile unchanged (`goals/declaration-only-builds/research/2026-11-13-build-after.md`).
- A lane editing generated files (package.json scripts, the catalog, turbo.json, the policy fingerprint, the cache baseline, the check-census baseline) merges main first and re-runs the generators.

Lane chore/ci-goals-finish

Reverse: Delete this checkpoint; it records a fact about main and changes no behaviour.

### Final-check refresh reads pin their diff options, 2026-11-14

Found during slice 7. The final-check refresh rule decides whether an ancestor's receipt carries to a new head from two git reads: the changed-path lists (`git diff R F` and `git diff MBR MBF`) and one patch per path (`MBR..R` against `MBF..F`). Both ran with git's porcelain defaults, so local config could change the verdict:

- `diff.ignoreSubmodules=all`, or a checked-out `.gitmodules` entry with `ignore = all`, hid a moved gitlink from the path list and emptied its patch, so a receipt carried to a head whose only change was a gitlink pointer.
- A textconv driver could empty both patches. `diff.context=0`, or a `-diff` attribute (a binary delta copies source bytes by offset), could hide a change to the patch's context.
- A file named like pathspec magic, such as `:(top)a`, was read as another path.

The path lists now pass `--ignore-submodules=none` through a new optional `ignoreSubmodules` on `Git.changedFiles`. Nothing else in config changes a `--name-only -z --no-relative --no-renames` list. The patch read runs `git --literal-pathspecs diff` with `PATCH_IDENTITY_DIFF_FLAGS` from `Yeet/internal/PatchIdentity.ts`. The flags pin submodule visibility and format, colour, renames, external diff, textconv, binary detection (`--text` replaces `--binary`, so a binary file diffs as bytes under the same context rule as text), the index line, the prefixes, context, hunk joining, the algorithm and the indent heuristic. Three settings stay unpinned because they cannot change the identity: `diff.relative` (git runs at the top level), `core.quotePath` (it respells only dropped header lines) and `diff.suppressBlankEmpty` (one-to-one on both sides). A receipt distance that cannot be read now chooses no receipt instead of an older one.

The rewrite proof's patch read in `HeadMove.ts`, which PR #3329 pins separately, can use the same flag list once both merge. It would gain `--text` and drop `--no-relative`, a no-op at the top level.

Lane fix/final-check-refresh-diff-pins

Reverse: Restore the unpinned filePatch argv and drop ignoreSubmodules from changedPaths in Yeet/internal/FinalCheckRefresh.ts; the kit option and PATCH_IDENTITY_DIFF_FLAGS can stay unused.

### Head-move classifier shares the patch-identity diff options, 2026-11-14

Found after #3337. The head-move classifier (`Yeet/internal/HeadMove.ts`) proves that a GitHub rewrite (#3130) or a merge of the base (#3329) left the pull request's patch unchanged. It kept its own diff flag list and read each patch with `--binary`. A binary delta copies source bytes by offset, so for a file git treats as binary (a real binary, a `-diff` attribute, or a diff driver with `binary = true`), two patches that differ only in the bytes around the lane's edit print the same delta.

A scratch repository with `data.txt -diff` reproduced it on main. The lane retags line 120 and the base retags line 118, keeping its length. Under the old flags the identities of `O..B` and `MX..HX` were equal (`dcc0b8c699936a1d`), and under `--text` they differed (`2a15e557679a05c3`, `9d1fe15e3c83d42b`). Git merges a `-diff` text file as text, so the replay-tree and clean-merge checks passed (a real binary changed on both sides conflicts and is refused there), and both `classify` and `classifyBaseMerge` returned `unchanged`: the review window stayed anchored at the earlier push. The same delta failed the other way when the base only inserted lines above the hunk, so an unchanged patch read as changed and re-armed the window.

The classifier now reads with `PATCH_IDENTITY_DIFF_FLAGS`, the refresh rule's list. `--text` replaces `--binary`. `--no-relative` is dropped because `diff.relative` is a no-op at the top level; the hostile-config rewrite test sets it and still carries. `--literal-pathspecs` was already passed, and a test now covers a path named `:(top)a`. The `diff-tree` read keeps its own pins. The existing base-merge replay answers are text files, whose output is the same under both lists: three of the four recorded patch texts were rebuilt in a scratch repository and matched byte for byte under the new flags, so none changed; a new recording covers the `-diff` file and keeps the `--binary` answers for an argv without `--text`.

Lane fix/head-move-shared-diff-flags

Reverse: Restore the local PatchDiffFlags list (--binary, --no-relative) in Yeet/internal/HeadMove.ts patchDigest; the binary-diff tests and binaryReplay go with it.

### Slice 3 (SCHE-08): admission unit schema, tolerant decoder and units gate implemented, 2026-11-14

Slice 3 lands SCHE-08's schema half on `feat/local-proof-admission-unit`: `AdmissionUnit`, `AdmissionWeightSource` and `AdmissionOwner` as optional keys on tickets, leases and the enqueue, admission, v3 release and withdrawal rows; `RecordedAdmissionWorkKind` as the tolerant reader of the persisted kind; and a `units` key on the v2 protocol marker, flipped with `bun run beep quality scheduler protocol --units on|off` and off by default (decision files `sche-08-admission-unit-schema` and `sche-08-units-protocol-gate`). Scheduler behaviour is unchanged: admission order, weights and the review-fix cap are as before, and with the gate off every record keeps origin/main's bytes. Gate evidence: `test/quality-scheduler-admission-unit.test.ts` (12 cases, Node and Bun, in-memory filesystem and a fixed procfs entry) covers the mixed-version decode in both directions, the gate off and on through `withQualityAdmission`, and a newer writer's lease charged instead of quarantined; the ciops frozen-journal replay is 41 of 41 (`evidence:s7` PASS) and stays 41 of 41 with the unit keys injected on every row (new `property 5b` in `apps/labs/ciops/test/projection.test.ts`). The gate stays off on the workstation until every live checkout runs this revision. Next for SCHE-08 is slice 6: the scheduler `Context.Service` facade and Cache's own work kind, written behind the same gate.

Lane feat/local-proof-admission-unit

Reverse: Revert the slice 3 PR; with the units gate off nothing on disk changed, and records written while it was on still decode on older revisions.

### Slice 4: beep-heavy rule retired from the orchestrate skill and runbook, 2026-11-14

Slice 4 lands PERIL-10's documentation half. `beep-heavy` is a slot wrapper installed outside the repo on 2026-10-06: it ran a command in `agent-runs.slice` after taking one of a few machine-wide `flock` slots. The exploration inventory found no `beep-heavy` unit since 2026-10-25, and no repo code calls it. The quality scheduler is the one admission authority (ruling D3), so live instructions now state what it does instead of the wrapper rule:

- `.claude/skills/orchestrate/SKILL.md`: the gate-table poller runs as a plain user unit (`systemd-run --user --unit=orchestrator-gate --collect --same-dir -E PATH ...`) or a T3 scheduled task. Hand-off re-creates a background poller as a `yeet ... --detach` job, a `systemd-run --user` unit or a scheduled task. "Where to launch" now says heavy commands need no wrapper: Yeet's full, merged-preview and review-fix proofs wait for weighted scheduler admission and run in `agent-run-<ticket>.scope`; other commands, such as `quality package-verify`, are not admitted yet (SCHE-02) and run directly; `beep-heavy` stays out of briefs.
- `docs/runbooks/practice-m365-contacts-seeding.md`: the two single-file live-test commands run without the `beep-heavy` prefix.
- `goals/design-figure-review-loop/PLAN.md`: its execution note no longer routes heavy commands through `beep-heavy`.

Left unchanged: `goals/oppold-corpus-salvage-restoration` (paused; its mentions are dated decision records and the frozen launch protocol of its paused extraction wave, which that goal revisits when it resumes); `goals/declaration-only-builds/ops/measure-build-baseline.ts` (a completed goal's script, where the mention is a usage comment); and every history, decisions and research file. The wrapper script itself and the personal memory notes that still describe it live outside the repo and are the operator's to retire.

PERIL-10 is now fully landed (slice 2 for the status summary and archive, slice 4 for the documentation).

Lane docs/local-proof-retire-beep-heavy

Reverse: Restore the removed beep-heavy lines in the three edited files from this commit's parent; the wrapper itself was never changed.

### Slice 5: live readiness monitor reused, 2026-11-14

Slice 5 lands PERIL-02 on `fix/local-proof-monitor-reuse`. `yeet monitor --until-ready --detach` now hands back a live readiness monitor for the same branch and readiness argv instead of submitting a second job, as long as the live job's time left under its runtime cap (its cap minus the time since it was submitted) is at least what `--job-max-runtime` asks for: it prints the existing job (its JSON record with `--json`) and a stderr note that states the job's time left and ends `not re-submitted`. When an earlier `job wait` on that job already returned inbox rows, a second note says so, because `job wait` does not return them again. A job is live while it is submitted or running with no cancel request and its runner process is not provably dead; a record whose runner is gone is named and skipped. The runner check moved from `Handler.ts` into `ProofJobLauncher.ts` (`readyMonitorRunnerStatus`, `pickLiveReadyMonitor`, `findReusableReadyMonitor`), and publish and the CLI share it. No record or schema on disk changed.

The defect at the old `ReadyGate.ts:565`: after a flip, `yeet ready` named any `running` record as the monitor still watching the pull request without checking its runner, so an agent could be told to `job wait` on a job that had died without a finalizer. The hint now runs the same runner check and, when only a dead record exists, says no detached monitor is registered and how to submit one.

Decision files `ready-monitor-argv-key` and `ready-monitor-cli-reuse-scope` record the key and the matching scope. Gate evidence: `test/yeet-ready-monitor-reuse.test.ts` (31 cases, Node and Bun, with a fake registry, submit and runner probe) covers two identical submissions yielding one job, the runtime rule on the TestClock (a 60-minute job 50 minutes in is not reused for a 30-minute request but is for 5 minutes, ten minutes left serves a ten-minute request exactly, a job without a readable start time is refused for a capped request, and an explicit `none` against a capped job submits), the earlier-wave note and the `--job-max-runtime` parse, a publish-submitted monitor handed back to a later `--detach`, a stricter request submitting a new job, a dead runner skipped, a registry read failure, other modes bypassing the lookup, and the ready hint, whose dead-runner case fails against the old lookup. `test/yeet-command-wiring.test.ts` adds publish submitting a new monitor when the live one runs with a longer settle timeout. PERIL-03's back-off (slice 8) can start; its 7-day A/B stays open in the acceptance criteria.

Lane fix/local-proof-monitor-reuse

Reverse: Revert the slice 5 PR; monitor --until-ready --detach submits a new job every time again, and job records are unchanged.

### Slice 6: scheduler facade and Cache work kind, 2026-11-14

Slice 6 lands SCHE-08's service half on `refactor/local-proof-scheduler-facade` (decision files `sche-08-scheduler-facade` and `sche-08-cache-work-kind`). Callers reach the scheduler through the `QualityScheduler` service (`admit`, `observe`, `reap`, `protocol`, `setEvictionProtocol`, `setUnitProtocol`, `history`, `archive`, `recordRoute`), with `QualitySchedulerLive` over the existing functions. Cache commands request their own `cache` kind at weight 1; with the units gate off the files keep origin/main's `review-fix` bytes, and the review-fix class cap counts Cache work as before. Scheduler policy is unchanged: admission order, weights, the cap and journal rows. Gate evidence: `test/quality-scheduler-admission-unit.test.ts` gains four cases (Node and Bun, in-memory filesystem, fixed procfs entry, TestClock): gate off writes origin/main's captured bytes for a Cache admission and withdrawal, gate on writes `cache` that a pre-SCHE-08 reader refuses, and a Cache ticket waits a heartbeat while two review-fix leases and one Cache lease fill the cap. The Cache tests replace the scheduler through a recording Layer and assert each site requests `cache` (dependency materialization in `cache-dependencies.test.ts`, protocol and signed pilot in `cache-signed-runner.test.ts`, the pilot in `cache-pilot-orchestration.test.ts`, producer workflow verification in `cache-workflow.test.ts`). The existing scheduler suites pass on Node and Bun. The units gate stays off on the workstation until every live checkout runs this revision. With this slice both halves of SCHE-08, the schema and the service, are implemented; the journal fields still wait on SCHE-09's retention for their readers.

Lane refactor/local-proof-scheduler-facade

Reverse: Revert the slice 6 PR; with the units gate off nothing on disk changed, and a cache lease written while it was on stays charged on slice 3 and later readers.

### Slice 7: review window survives an unchanged base merge, 2026-11-14

Slice 7 lands PERIL-09 (ruling D12) on `feat/local-proof-review-window-anchor`. A push that only merges the synchronized base into the pull request keeps the review-window anchor where it was when #3130's head-move classifier proves the PR's own patch unchanged: the new head is one two-parent commit whose first parent is the old head and whose push row moved the branch from it, the merged commit is on `base.sha`, the pushed tree is git's clean automatic merge, and the three-dot patch has the same identity before and after. `ReviewWindow.ts` walks the anchor back across consecutive proven base merges and stops at the first row that is not a proven base-merge push. That is usually the push that changed the patch; when it is a force-push row, the anchor stays at that rewrite's push, even for an unchanged GitHub rewrite, and not at an earlier push that changed the patch. The monitor and its inbox rows, `yeet status --remote`, `yeet merge-gate`, `yeet gate-table` and the REST gate (`yeet gh pr status`) all read one anchor; a carried window prints `carried across N base merge(s) from <sha>`. A conflict resolution, an edit inside the merge, a base change next to a PR hunk, a force push of the merged head, a shallow history, a failed read and any unknown verdict re-arm; an unchanged GitHub rewrite of a head that is not a merge still keeps the earlier anchor under #3130's rule. An ordinary push costs no new request and no fetch: whether the head is a merge commit comes from the timeline the window already reads, or else the local object store; only a two-parent head reads the ref activity and is fetched, each object at most once per head per checkout per process with a 60-second bound, and a failed or timed-out fetch re-arms without failing the read (review finding on #3329). The window length stays 20 minutes. The AGENTS.md mergeable definition, the yeet skill (`references/merge-loop.md`) and the orchestrate skill state the rule in the same change. Decision files `peril-09-base-merge-proof-on-head-move-classifier`, `peril-09-merge-probe-gates-github-reads` and `peril-09-conservative-carry-limits` record the design.

Gate evidence: `test/yeet-review-window-base-merge.test.ts` (30 cases, Node and Bun, no checkout, no network, TestClock) replays git 2.56.1 output recorded from a scratch repository (`test/support/YeetBaseMergeReplay.ts`) through the real classifier over `Git.layerTest` and a scripted spawner, and recorded GitHub reads through the real REST client. Clean merge keeps (the window elapses from the PR's earlier push); conflict touching PR lines re-arms; unknown identity re-arms (shallow history, a failed activity read, a push that did not move the branch from the merge's first parent, a force-pushed merge). The suite also covers the edited merge, the moved hunk context, a base that absorbed the whole patch, a merged commit off the base, a two-merge chain, a merge on top of a force-pushed cascade (the cascade's push anchors, though the rewrite proof would have carried it), a carried root without a check suite, the read gate that spends no GitHub call on an elapsed window or a plain commit, the fetch cost (an ordinary head the checkout lacks runs no git process whether or not the timeline lists it; a two-parent head the checkout lacks is fetched once and proven, and a second read fetches nothing; a failed fetch re-arms both reads and is attempted once for its head, while another head still asks for a shared object; a hung fetch times out as unknown on the TestClock; `yeet gate-table` over three ordinary pull requests the checkout lacks runs no git process), a second recording from a scratch repository whose `.gitmodules` sets `ignore = all` (a PR whose only change moved a gitlink and was absorbed by the base: it refuses and the window re-arms, where an unpinned `diff-tree` saw no entry on either side), the carry schema's legacy decode, and the REST gate and gh-login status read agreeing on the anchor. Mutating the carry to accept every merge fails four of its cases; dropping the fetch-attempt set fails two, ignoring the timeline fails two, letting the local probe fetch fails three, and keying the set by object alone fails one. `test/yeet-head-move.test.ts` adds a real-git case: under `diff.ignoreSubmodules=all`, a GitHub rewrite that moves a gitlink to another commit refuses on `patch` (`vendor/lib differs`), where the unpinned diff gave both sides an empty digest; dropping either submodule pin fails one case. The existing review-window, head-move, merge-gate, ready-gate, gate-table and monitor suites pass unchanged apart from the carry record's new `merges: 0`.

Lane feat/local-proof-review-window-anchor

Reverse: Revert the slice 7 PR; every push, a clean merge of the base included, re-arms the 20-minute window again, and no record on disk changes.

### Slice 9: force reason recorded, narrowed force shadowed, 2026-11-14

Slice 9 lands TURB-05's shadow on `perf/local-proof-force-reason` (decision files `turb-05-force-receipt-on-attempt-row`, `turb-05-installed-tree-digest` and `turb-05-patch-only-commits-unforced-today`). `decideTurboForce` in `Yeet/internal/TurboForce.ts` is the force decision, moved from `Handler.ts`. Repair, verify and publish force every dependency-sensitive step when `bun.lock` changed, as before, and now also when a file under `patches/` or the root `patchedDependencies` changed, or the root `overrides` or `resolutions` changed. That widening closes the stale-green hole for patch-only and override-only commits (#2873 was one) and is the only change to the forced set. Every repair, verify and publish attempt-started row now carries `turboForce`. It holds the actual reasons (each trigger that applied) and a shadow: the narrowed reasons (the actual ones without `lockfile-changed`) and, when `bun.lock` changed, each package's locked installed-tree digest at the merge base and HEAD, with the packages whose digest changed. A run logs one `turbo force shadow:` line when it forces or the shadow is unavailable. Nothing reads the shadow to plan or decide (ruling D14).

Gate evidence: `test/yeet-turbo-force.test.ts` (29 cases, Node and Bun, a `Git.makeTest` repository double and WebCrypto digests, no `node_modules` or live repository reads). It checks the digest inputs line by line; that a nested bump moves one package and a root bump moves every package; the reasons and log lines of lockfile, patch-only, `patchedDependencies` and override forces; that a failed diff forces nothing and an unreadable merge base or root manifest keeps the path triggers; and, for every mode across eight install-input scenarios, that every run the lockfile check forced is still forced, that only the patch and override triggers are added, and that a forced run forces the steps a lockfile force always did. `test/yeet-command-wiring.test.ts` asserts the receipt reaches the attempt-started row of a real publish run. A row written before the field decodes with it absent. `TurboForce.ts` has full statement, branch and function coverage.

Measured on this checkout under load: the decision takes 43 to 55 ms, and the shadow takes 0.62 s on a lockfile attempt (209 packages) and 17 ms otherwise. Still open for TURB-05: the undeclared-import invariant, a shadow ledger over at least 10 lockfile attempts in fresh-install and pre-installed layouts, and the flip.

Lane perf/local-proof-force-reason

Reverse: Revert the slice 9 PR; only a bun.lock change forces again, the decision returns to Handler.ts, and attempt rows written with turboForce still decode on older revisions.

### Slice 11 (SCHE-06): backfill and fairness model with property laws in the ciops lab, 2026-11-18

Slice 11 lands SCHE-06's model on `t3/ciops-model-backfill-fairness` (decision file `sche-06-backfill-model`): `apps/labs/ciops/src/backfill/` holds the schemas, the `BackfillModel` service, the pure policy (protected ordering, origin-then-checkout fairness on windowed token-milliseconds, EASY backfill against the head's projected start, the conditional bound stamped at protection) and an event-driven simulator. `test/backfill-fairness.test.ts` (16 cases) states the SPEC laws under adversarial effect/Arbitrary streams (continuous tiny arrivals, a one-origin flood, oversized units, crashes and overruns) and two mutants that the laws reject. The live scheduler is unchanged; slice 12 ports `attemptVerdict` into `selfMayAttempt` behind the existing skippable checks and A/B-tests tail waits. SCHE-09's pressure stamps were switched on at 2026-11-17T23:46:54Z, which slice 12's A/B reads.

Lane t3/ciops-model-backfill-fairness

Reverse: Delete this checkpoint with the slice; it records lab evidence and changes no scheduler behaviour.

### Slice 12 (SCHE-06): verdict in selfMayAttempt behind default-off gates, with the journal tail-wait A/B, 2026-11-18

Slice 12 lands the live port on `t3/local-proof-backfill-self-may-attempt` (decision file `sche-06-live-port-and-tail-wait-ab`). The SCHE-06 sections of repo-cli's `QualityScheduler.ts` and `QualityScheduler.schemas.ts` hold the verdict on live tickets and leases. `selfMayAttempt` applies it after the deployed skippable checks only while the protocol's new `backfill` or `fairness` key is on, and both default `off`. Under `easy`, tickets declare a journal-derived p90 ETA and stamp their bound when they become protected. `quality scheduler protocol` gains `--backfill` and `--fairness`. With both keys off, no record changes. The ciops lab gains `JournalReplay.ts` and `apps/labs/ciops/scripts/backfill-ab.ts`, the A/B over a recorded journal. On 377 recorded chains, backfill fired zero times in every arm, because heavy work is one 3-token kind, and fairness raised the p99 and max waits at capacities 8 and 6. The gates stay off: the driver decides, and the A/B is re-run once slice 13 puts mixed-weight units on the queue. Gate evidence: `test/quality-scheduler-backfill.test.ts` (14 cases, including 400 seeded queues on which modes-off equals the deployed rule) and `apps/labs/ciops/test/backfill-journal-replay.test.ts`.

Lane t3/local-proof-backfill-self-may-attempt

Reverse: Delete this checkpoint with the slice; the gates default off, so it records code and evidence that change no admission.

### Slice 10 records the SCHE-07 memory shadow, 2026-11-29

The planned shadow start is 2026-11-29 on the workstation, where the existing pressure protocol is on. The first retained release with a memory sample is the observed start. If the first sample lands on 2026-11-29, the earliest read is 2026-12-13 at the same UTC time. If rollout or the first sample comes later, use the exact start and read timestamps printed by the history command. A checkout with no sampled releases has no observation window.

After 14 days, run `bun run beep quality scheduler history` on each participating host while the SCHE-09 segments are retained. Keep the corresponding `history --json` rows for the census. Compare sampled nonce and unit membership with the admitted and released records. Treat a nonce missing either its admission or release row as uncovered, including when an older writer trimmed it without archiving or an archive segment was pruned. Also count killed runs, unverified scopes, and unreadable samples as uncovered. Report counts by reason and unit alongside the verdict. The acceptance result requires evidence of coverage and zero undercharges against the estimate available at admission, including first observations and overlapping leases. File bytes are recorded separately from the anon-based charge, because capacity already accounts for reclaimable file cache.

The sampler reads cgroup v2 memory counters in a child fiber after admission and attaches the peaks to the existing release row. The report only raises its estimates and the admitted weight stays static. Slices 13 and 15 depend on slice 10 and must wait for its measured gate. Any switch-over is a separate change.

Reverse: Revert the sampler to stop recording memory samples. Retained v3 rows remain readable on older revisions.

### Slice 16 provides typed admission backpressure, 2026-11-29

The admission wait folds retained journal transitions and the live scheduler capacity snapshot into a typed advisory. The local wait clock starts at the same point as before. At two minutes it still prompts the caller to inspect the wait, and at ten minutes it also tells the caller how to record a final-check skip and use hosted proof. Admission keeps waiting after the advisory. The scheduler reads retained rows at the existing milestones and treats unreadable history as empty. It uses the pressure values the promotion scan already collected.

Pure fixtures cover both milestones, settled and unrelated journal rows, and absent history. The scheduler progress test checks that the hosted advice prints once and never before 600 seconds. Hosted CI supplies the coverage proof.

Lane t3/typed-admission-backpressure

Reverse: Revert the slice to restore the original progress messages. The journal and admission protocols require no migration.

### Slice 17 records the Bun replay obligations, 2026-11-29

The workspace census records the Node and Bun obligations declared by the unit and coverage scripts. For the first audited set, @beep/data and @beep/types, the hosted planner must produce a single Node/V8 coverage invocation with the same nonempty Vitest file inventory as the canonical Bun invocation and with no preparations or continuations. Repo-cli remains on both runtimes, and every package outside the audited set keeps its declared obligations. The census does not change execution. Slice 18 also requires slice 15 and COVE-03 (#3679). Slice 26 can use the census for advisory selection and separately requires TEST-10 and COVE-03.

Reverse: Revert the census, parity test and packet evidence together.

### Slice 13a implements the default-off CPU admission term, 2026-12-21

Implemented SCHE-02 slice 13a against origin/main 429877dbf4, including the required upstream commit. The lane began clean with no stash entries or interrupted proof processes. Upstream source and packet decisions confirm prerequisites 3, 6 and 12; no competing CPU implementation was found among the inspected live source, branch refs and recorded sessions. Graft was unavailable in this environment.

The default-off implementation adds the optional CPU pool, derived slot policy, unit metadata, tolerant work kinds, protocol mode, memory-conjoined CPU selection and race rollback, light bypass with memory reservations, CPU-aware EASY projection, occupancy and existing-row shadow evidence. The implementation decision is sche-02-cpu-term-default-off. Root-task and final-check callers, width sharing, profiles, memory calibration and live settings remain unchanged.

Public-safe proof receipts: a normal frozen install completed in this lane; nine scoped scheduler, admission-unit, backfill, backpressure, pressure, memory-shadow, host-budget and compute-profile suites passed 309 tests on Node and 309 on Bun with one worker and no file parallelism. The eight new CPU cases exercise pool boundaries, unshared-plan classification, two-of-three slot eligibility, memory safety, multiple passed-head reservations, fairness and EASY, mixed-version decoding with cpu on, deterministic race rollback, shadow would-wait rows, real queued admission followed by slot release, off-mode field omission, missing or invalid pools and absent budget files. All resource values are synthetic and filesystem boundaries use the in-memory filesystem.

The required package-verify @beep/repo-cli --quick passed lint and source/test checking. Existing package-wide undeclared-environment advisories in unchanged Laws.command.ts and check-gate-flake.test.ts remain advisory; this slice changes neither their source nor a baseline or exception. The normal worker Yeet final-check is run on the committed content-final head; its exact-head receipt and result are retained with the handoff. No manual skip or full-monorepo heavy proof is used.

The separate dated SCHE-07 history receipt reports FAIL on undercharges and incomplete coverage. It was supplied by the orchestrator without additional collection in this lane. Slices 13 and 15 remain held; the CPU key remains off, with no activation, services, backfill change, live experiment, PR or merge in this lane.

Lane feat/sche-cpu-13a-20261221-worker

Reverse: Keep cpu off to restore memory-only admission; revert the slice to remove the additive implementation.

### Slice 13a review corrects zero-slot admission and publication artifacts, 2026-12-21

Independent review of 383cd518f8 found that an overfull CPU pool incorrectly blocked zero-slot work. Selection, EASY projection, deterministic prefix checks, promotion rollback and the shadow verdict now charge only positive-slot requests. Memory limits, passed-head memory reservations, fairness order, class caps and checkout exclusion still apply. The synthetic regression uses three legacy full-proof holders against two CPU slots and verifies zero-slot quality-task, publish, review-fix and Cache work in on and shadow modes. Positive-slot work still waits. A second controlled boundary shrinks the pool between selection and promotion, proves rollback before use and resumes after capacity is restored.

The official scoped schema-catalog check found drift, and the policy-fingerprint check rejected a shell-to-command dependency. Shared host-budget schemas now live in MemoryStats.schemas.ts, with the existing Quality API re-exported. Fingerprint verification is current without changing generated task seals or any cache baseline. Supported narrowed writers changed only the canonical repo-cli schema shard (three CPU entries and the relocated budget entry) and instrumentation shard (the CPU protocol setter span); scoped checks are current, with no unrelated artifact or architecture-document drift.

Nine serial suites pass 310 tests under pinned Node 22.23.4 with V8 and 310 on Bun. The last fixture edit was additionally rerun as nine passing CPU tests on each runtime; its blob is retained in the private proof bundle for comparison with the commit. Scoped V8 hits 77 of 77 added scheduler statements and 67 of 67 added branch outcomes, with 99.15 percent full-file scheduler line coverage. This diagnostic does not replace the hosted package coverage gate or update its baseline. Pressure stamps, unit variants, legacy metadata fallback, zero-slot reservations and real promotion rollback are exercised. The race fixture uses observed retry state and bounded TestClock steps rather than an increased timeout.

Targeted Effect Vitest has zero findings, comment law has zero findings, and package laws have zero blocking findings; the existing terse-effect advisories remain unchanged. Required package quick verification and a fresh exact-head normal worker final-check precede the single authorized nonforce branch update. That update is conditional on the remote still naming 383cd518f82e065c14948f79965e395c93ae43f3. No PR, deployment, machine setting or activation is performed. The separate memory census remains FAIL and holds slices 13 and 15.

Lane feat/sche-cpu-13a-20261221-worker

Reverse: Keep cpu off; revert the review correction together with its owned catalog entries if removing the CPU term.

### Slice 13a scoped Fallow and Effect compiler proof, 2026-12-21

The pre-publication scoped Fallow audit against 429877dbf4 identified introduced cognitive complexity in CPU bypass selection and the combined synthetic filesystem fixture. A shared lightCpuBypassFits query now preserves addition-based memory reservation comparisons across selection and verdict paths. Eight private fixture helpers retain all 89 assertion ASTs unchanged. A typed admissionCpuSlotCapacity query preserves the existing slots getter and makes its runtime use visible to static analysis. No Fallow threshold, configuration, baseline, exception or public policy changed.

The final scoped audit passes with zero dead-code issues, zero complexity findings and zero duplication groups. Package quick lint/check and the nine synthetic CPU fixtures on Node pass; the matching Bun fixtures and fresh exact-head normal worker final-check complete the local receipt. Earlier serial targeted suites pass 42 tests on each runtime, and the legacy scheduler suite passes 173 tests on Node. Existing coverage receipts remain attributed to their original published head rather than the refactored layout.

Both effect-tsgo tsrs and the lane tsrs executable report the Effect-patched 7.1.0-beta+effect-tsgo.0.74.4 compiler; the retained package source/test check evidence includes Effect diagnostics. The corrected commit is held locally under the orchestrator's no-push/no-PR instruction. CPU remains off, profiles and live settings remain unchanged, and the separate memory census remains FAIL with slices 13 and 15 held.

Lane feat/sche-cpu-13a-20261221-worker

Reverse: Keep CPU off; revert the scoped refactor with its tests if removing the CPU admission term.

<!-- beep:decisions:end -->
