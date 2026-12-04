# ci-lane-economics — friction and opportunity ledger

Record receipts at the moment friction happens (what you were doing, the
evidence, what would have prevented it). Redact for the public repo.

## Seed context (2026-08-13, from the split)

- Pre-cache hosted p50s: Lint ~43.6m, Test Unit ~23m, Property Laws ~22.4m.
- The ~9-minute type-graph import inside vitest re-pays per heavy-import
  suite; caching cannot fix it — per-slice sharding is the lever.
- Fleet Docgen/Lint hangs from the runMain success-exit class are FIXED
  (#673); do not let historical hang data pollute the census.

## 2026-08-13 — the lane-timings collector stops before the census boundary

- **Doing:** building the P0 cache-warm census from the Check workflow after
  the #673/#674 rollout boundary.
- **Evidence:** `bun run beep ci lane-timings --help` can select only the most
  recent 1-100 runs. It cannot select a workflow, event, time/SHA boundary, or
  required contexts, and its rows omit run event/SHA plus Turbo task hit counts.
  The census therefore required separate Actions run/job/log API joins; one
  unquoted `?filter=all` endpoint also triggered zsh glob expansion before the
  call reached `gh`.
- **Would have prevented it:** make `ci lane-timings` accept workflow,
  since/until, event, and job-name filters; carry run metadata into every row;
  and parse the final Turbo `Cached: X cached, Y total` line for lanes declared
  `uses_turbo: "true"`. The collector should emit the percentile and flake
  populations separately so later packets do not rebuild this join ad hoc.

## 2026-08-13 — required-context metadata drifted from the live ruleset

- **Doing:** reconciling the P0 lane table with the repo-local CI lane registry.
- **Evidence:** live ruleset `10240248` returns 16 required contexts and omits
  `JSDoc Ratchet`, while `CiLane.ts` marked that visible lane `required: true`
  and its test described a frozen 17-context set.
- **Would have prevented it:** generate or periodically verify the descriptor's
  `required` flags against the live ruleset, with an explicit offline snapshot
  and provenance date rather than hand-maintained metadata.

## 2026-08-13 — raw phase edits accept invalid status tokens until schema proof

- **Doing:** advancing the packet from P1 into P2 after signing the placement
  decision.
- **Evidence:** `jq` accepted `"in_progress"`, but the canonical
  `GoalPhaseStatus` is `"in-progress"`. The mistake surfaced as two failures
  only after the five-minute repo-CLI test lane reached the tracked-manifest
  census.
- **Would have prevented it:** a schema-aware goal phase-transition command, or
  running `bun run beep goals doctor` immediately after every raw manifest
  status edit and before any broad test lane.

## 2026-08-13 — Yeet repair hint contradicted its structured failed sublane

- **Doing:** attributing the first full publish proof failure after the P0/P1
  packet update and initial P2 CI changes.
- **Evidence:** the structured proof result identified only `quality:lint` as
  failed and showed SAST passing, but the terminal repair hint classified the
  failure as SAST. A direct goal-index check then identified the actual lint
  failure: `goals/INDEX.md` had not been regenerated after the manifest phase
  changes.
- **Would have prevented it:** derive the repair hint from Yeet's structured
  failed-sublane result before applying broad output fingerprints, and have the
  manifest writer regenerate or explicitly name the goal-index follow-up.

## 2026-08-13 — Bun cannot directly refresh a transitive-only package

- **Doing:** clearing a newly revised Nano ID advisory that appeared between
  two Yeet publication attempts.
- **Evidence:** `bun update nanoid` added Nano ID 6 as a root dependency while
  leaving PostCSS on vulnerable Nano ID 3.3.17; refreshing or temporarily
  adding/removing the package also restored the stale transitive lock entry.
  The minimal repair was a one-line lock resolution to 3.3.18 using the npm
  registry integrity, proven by frozen install and the repository security
  lane.
- **Would have prevented it:** a documented repo command for refreshing one
  transitive resolution without adding a root dependency, or a package-manager
  mode that accepts a transitive package plus exact version and preserves it
  after the temporary root edge is removed.

## 2026-08-13 — trusted file dependency installed without its build artifact

- **Doing:** completing the clean-HEAD Yeet proof after the CI lane changes.
- **Evidence:** a fresh frozen install left the trusted file dependency
  `@pulumi/gharunners` without its ignored `bin/` output. Both the package Check
  task and the independent test-tsgo census then resolved generated TypeScript
  source under the repository's stricter compiler policy and failed. Running
  the dependency's own postinstall produced its intended JavaScript and
  declarations, after which both infra typecheck shapes passed.
- **Would have prevented it:** make the root install lifecycle explicitly run
  the generated SDK's postinstall; do not rely on Bun to execute lifecycle
  scripts for a trusted `file:` dependency nested under a workspace.

## 2026-08-13 — a failed matrix job cannot be retried while its workflow is running

- **Doing:** recovering the first P2 hosted admission wave after `Test
  Integration` lost its GitHub-hosted runner.
- **Evidence:** PR #684 attempt-one run `31723283969`, job `94525310886`,
  received the runner shutdown signal after 10m25s; the verification step was
  cancelled and four Turbo tasks exited 137. A targeted job-rerun API call then
  returned `403: The workflow run containing this job is already running`, so
  recovery had to wait for unrelated long-running matrix jobs to finish. The
  accepted targeted retry, job `94533388363`, then reproduced the shutdown on a
  different hosted runner after 11m21s total / 8m05s of Turbo work, firing the
  packet's hosted-placement rollback.
- **Would have prevented it:** give required lanes independently rerunnable
  workflow boundaries, or add an external closeout retry policy that recognizes
  the runner-shutdown signature and retries the failed job once the workflow is
  terminal without laundering the failed attempt into duration percentiles.

## 2026-08-13 — retrying an obsolete run cancels the current-head matrix

- **Doing:** closing PR #684 after rolling `Test Integration` back from the
  GitHub-hosted experiment to `beep-ec2-heavy`.
- **Evidence:** current-head run `31726953139` started for the rollback commit,
  but a targeted retry of pre-rollback run `31723283969` was accepted at
  17:42:22Z. The shared workflow concurrency group began cancelling every
  current-head job during checkout at 17:42:24Z, leaving a wall of red checks
  with no source task having run. Cancelling the obsolete retry was required
  before publishing a fresh exact-head run.
- **Would have prevented it:** scope retry automation to the PR's current head
  SHA and refuse stale-run reruns; alternatively include the head SHA in the
  concurrency key so a stale diagnostic retry cannot evict current-head proof.

## 2026-08-13 — concurrent checkout proofs contaminated local lane timings

- **Doing:** running the exact-head full Yeet proof to establish correctness
  and collect clean local task weights for the P2 Coverage redesign.
- **Evidence:** five independent checkout proofs were simultaneously running
  the test-tsgo census on the same host. The exact-head proof finished green,
  but its CPU-bound wall times were resource-contended and therefore are not
  representative performance weights.
- **Would have prevented it:** a host-wide quality concurrency lease or
  fleet-aware local scheduler that serializes heavyweight proof phases across
  sibling checkouts while allowing unrelated lightweight work to continue.

## 2026-08-13 — local coverage timing hid fleet contention

- **Doing:** admitting the five-shard Coverage Regression redesign on the live
  32-GB fleet runner after its complete local proof passed.
- **Evidence:** PR #698 job `94583467537` passed all 124 package comparisons but
  took 22m18s. Its 43-second prebuild was not the bottleneck: four mixed shards
  took 14m59s-15m54s while the isolated `@beep/repo-cli` shard stretched from
  its 12m48 baseline weight to 20m16s under five simultaneous Vitest coverage
  processes.
- **Would have prevented it:** a fleet-parity performance runner for admission
  tests, or a coverage planner invariant that caps aggregate shard concurrency
  at the runner's already accepted Turbo concurrency.

## 2026-08-13 — review-fix proof omitted a blocking Effect law

- **Doing:** publishing the final review fixes for the P2 Coverage redesign.
- **Evidence:** two consecutive `yeet repair --tier review-fix` passes completed
  green, but the hosted Lint Policy job then found one introduced `effect-fn`
  violation in `Ci.command.ts`: an `Effect.forEach` callback directly returned
  `Effect.gen`. The focused `bun run beep laws effect-fn --check` caught the
  corrected shape immediately.
- **Would have prevented it:** include every blocking hosted policy law in the
  review-fix tier, or report excluded blocking sublanes explicitly before the
  tier can be treated as publish-ready proof.

## 2026-08-13 — cold hosted build failed once but passed clean reproduction

- **Doing:** admitting the four-shard Coverage shape after PR cache access was
  changed to local-only on main.
- **Evidence:** exact-head job `94603831042` failed during its prebuild with
  transient `@beep/nlp` TypeScript/Effect diagnostics after 17 of 52 tasks. A
  fresh detached clone of the same commit then completed the full local-only
  root build with 128/128 tasks, zero cache hits, in 1m11s.
- **Would have prevented it:** make cold-build repeatability a first-class CI
  probe and automatically retry this diagnostic signature once before
  classifying it as a deterministic source failure.

## 2026-08-13 — Turbo concurrency did not bound Vitest worker fan-out

- **Doing:** admitting the four-shard Coverage Regression candidate on the
  existing eight-vCPU fleet runner.
- **Evidence:** PR #698 job `94608048289` took 24m10s and failed. Three mixed
  shards passed in 15m30s-16m46s; the shard containing `@beep/repo-cli` took
  19m13s and failed ten explicit 5-second timeout tests plus one 1-second
  timing assertion. Although each shard used Turbo concurrency one, every
  package-local Vitest process could still size its worker pool from the whole
  host, oversubscribing four co-resident shards.
- **Would have prevented it:** treat subprocess worker pools as part of the
  lane's aggregate concurrency budget and pass an explicit per-shard Vitest
  worker cap derived from host vCPUs divided by shard count.

## 2026-08-13 — cold hosted prebuild flaked a second time

- **Doing:** admitting the two-worker four-shard Coverage Regression candidate
  on PR #698.
- **Evidence:** run `31753283207`, job `94623544457`, failed after 1m26s when
  the cold prebuild reported `thunk.ts is not a module` and missing exports
  after five successful tasks. A clean detached worktree at exact merge ref
  `c72c8e1ab3` then passed all 128 forced build tasks with zero cache hits in
  1m03s. Targeted retry job `94625871718` passed the same prebuild.
- **Would have prevented it:** make cold-build repeatability a first-class CI
  probe and retry this known impossible-diagnostic signature once before
  classifying it as a deterministic source failure.

## 2026-08-13 — uniform two-worker cap preserved correctness but missed time

- **Doing:** admitting the two-worker four-shard Coverage Regression candidate
  on the existing eight-vCPU fleet runner.
- **Evidence:** targeted retry job `94625871718` passed every test and compared
  all 124 package summaries, but took 23m23s. Its cold prebuild took 3m38s and
  the four shards took 15m32s, 16m58s, 17m26s, and 18m23s. The cap removed the
  prior repo-cli timeouts but left insufficient CPU throughput for the charter.
- **Would have prevented it:** a fleet-parity capacity model that includes the
  cold prebuild and tests a small bounded worker-cap curve instead of treating
  host-vCPU equality as the only safe candidate.

## 2026-08-13 — uniform three-worker cap added contention without throughput

- **Doing:** admitting the four-shard, three-worker Coverage Regression
  candidate on PR #707.
- **Evidence:** run `31759003628`, job `94641084512`, failed after 23m08s. The
  cold prebuild took 3m30s; the three mixed shards passed in 16m05s, 16m32s,
  and 17m16s, while the repo-cli shard failed after 18m16s when a bounded-work
  assertion measured 1026.30ms against its 1000ms ceiling. There was no OOM or
  runner shutdown. The repo-cli Vitest config disables file parallelism, so
  raising `maxWorkers` could not shorten its 728.76 seconds of serial imports.
- **Would have prevented it:** profile the long pole's Vitest configuration and
  phase breakdown before raising a uniform worker cap; explicitly parallelize
  the serial file-import boundary under a bounded coverage-only worker pool.

## 2026-08-13 — root lint-fix did not accept file paths

- **Doing:** formatting the focused Coverage Regression implementation files.
- **Evidence:** `bun run lint:fix -- <two paths>` routed the paths to Turbo as
  task names and exited with `Missing tasks in project`; no files were changed.
- **Would have prevented it:** expose or document a canonical file-scoped
  formatter entrypoint distinct from the root task-oriented lint-fix command.

## 2026-08-13 — stale zero-cache flags became mutually exclusive

- **Doing:** running the forced local full-path proof for the five-shard
  coverage candidate.
- **Evidence:** Turbo 2.10 rejected `--force --remote-only` before executing a
  task because cache configuration cannot be combined with `force`; the prior
  proof recipe had treated both as compatible zero-cache controls.
- **Would have prevented it:** keep one canonical forced-execution recipe in
  the packet or CLI and validate it against the pinned Turbo version.

## 2026-08-13 — main advanced across an expensive local proof

- **Doing:** proving and preparing the five-shard PR #707 revision for
  publication.
- **Evidence:** `origin/main` advanced from `ddc8a873b1` to `5ca003a342` while
  the forced full coverage proof ran, including a concurrent edit to this
  ledger. Rebasing therefore required additive conflict resolution and made
  the successful old-base proof non-authoritative for the final head.
- **Would have prevented it:** refresh and pin the intended merge base
  immediately before expensive proof, and serialize writes to the active
  packet ledger while an admission candidate is being closed out.

## 2026-08-13 — main advanced again between verification and publish

- **Doing:** publishing the fully verified five-shard PR #707 revision.
- **Evidence:** Yeet reused the exact full proof but refused publication because
  `origin/main` advanced from `5ca003a342` to `9c621da122` and overlapped the
  coverage task test. The landed commit also edited all three active packet
  evidence files, requiring another additive rebase and making the completed
  proof non-authoritative for the final head.
- **Would have prevented it:** serialize the final proof/publish window for an
  active packet, or have the publisher pin and atomically lease-check the base
  before starting the expensive proof.

## 2026-08-13 — rebased cold prebuild hit transient TS2589

- **Doing:** repeating the forced full-coverage proof after rebasing PR #707
  onto the newly advanced main.
- **Evidence:** the zero-cache prebuild stopped after nine seconds when
  `@beep/box` reported `TS2589: Type instantiation is excessively deep and
  possibly infinite`; an immediate focused `@beep/box` build passed in under
  one second without a source change. A retry moved the same failure to
  `retired:xai` after 60 successful tasks; its immediate focused build also
  passed. A process census showed a sibling checkout simultaneously running
  many Vitest workers and a high-CPU tsgo check on the shared host.
- **Would have prevented it:** retry this known transient compiler-depth
  signature once at the failed package boundary before discarding an otherwise
  admissible full-path proof.

## 2026-08-14 — wall-clock perf assertion still flakes under capped coverage shards

- **Doing:** babysitting PR #695 (unrelated refactor) through the post-#698
  sharded Coverage Regression lane.
- **Evidence:** run `31757037521` job `94634965992`: `coverage:shard-1`
  (`--maxWorkers=2`) failed only
  `test/qa-command.test.ts > JudgeCheck JSON extraction > stays bounded on
  pathological balanced-object output` — `expected 1050.17 to be less than
  1000`; 1513 of 1519 passed. The worker cap fixed the 5-second timeout class
  but a 1000ms wall-clock bound still sits within instrumentation jitter, so
  any root-file-touching PR can draw this flake. Rerun attributed as
  environment-only, not content.
- **Would have prevented it:** exempt wall-clock performance assertions from
  the coverage runtime (env-guard them off when coverage instrumentation is
  active) or express the bound relative to an in-run calibration constant
  instead of absolute milliseconds.

## 2026-08-14 — green correctness merged before timing admission

- **Doing:** monitoring the final PR #707 Coverage Regression wave and waiting
  to admit or reject the five-shard shape against the packet's 20-minute gate.
- **Evidence:** job `94664247028` completed green in 23m14s, with the
  verification step itself taking 22m00s. The PR was merged externally three
  seconds after the job ended, before the timing evidence could be classified
  and the packet closeout state could be written. The implementation is
  correctness-green but economics-rejected, so a successor PR is required.
- **Would have prevented it:** hold merge until the active packet records its
  admission decision, or make packet admission/closeout a protected required
  context for performance-governed changes.

## 2026-08-14 — moving main carried a stale generated goal index

- **Doing:** running the canonical full Yeet verification for the bounded
  eight-shard successor after refreshing to the latest `origin/main`.
- **Evidence:** build, security, lint subcommands, and all 128 package
  typechecks passed, but the aggregate lint lane exited only because
  `goals/INDEX.md` on the refreshed base reported 143 packets while the live
  manifests projected 144. The candidate changes no goal manifest; regenerating
  the index changed only the packet and active counts.
- **Would have prevented it:** require the generated goal-index check on main
  before merge, or regenerate `goals/INDEX.md` in the PR that adds a packet
  manifest so unrelated successors do not inherit the drift.

## 2026-08-14 — eight-shard correctness merged before timing admission

- **Doing:** admitting PR #716's bounded eight-shard Coverage Regression shape
  against the packet's 20-minute live-fleet ceiling.
- **Evidence:** job `94695402310` passed every check without timeout, shutdown,
  or OOM, but took 22m18s. The PR merged externally 2m52s after the job ended,
  before the rejected timing result was written into the packet.
- **Would have prevented it:** require the packet's timing-admission decision
  before merging performance-governed changes, even when correctness is green.

## 2026-08-14 — checkout ownership changed during successor closeout

- **Doing:** publishing and monitoring the verified eight-shard successor from
  its feature branch.
- **Evidence:** the normal checkout was switched to unrelated runner work while
  the coverage branch was published, merged as #716, and deleted. Reconstructing
  the exact result required hosted PR state plus reflog evidence before the next
  candidate could start safely.
- **Would have prevented it:** serialize branch ownership through Yeet closeout,
  or reserve an explicit execution worktree for the performance admission loop.

## 2026-08-14 — nested worktree broke fixed-depth TypeScript resolution

- **Doing:** isolating the nine-shard candidate from unrelated work in the
  normal checkout, then running the focused repo-cli package typecheck.
- **Evidence:** a worktree nested under the repository made fixed-depth config
  paths resolve source from the parent checkout and emitted unrelated missing
  Node and `Float16Array` types; the candidate's 105 focused tests and Biome
  check passed in the same location.
- **Would have prevented it:** create execution worktrees as sibling checkouts,
  or make root/config resolution derive from the current Git common directory
  instead of assuming a fixed package depth.

## 2026-08-14 — scoped repair rewrote an unrelated inherited finding

- **Doing:** running the canonical Yeet repair pass for the nine-shard
  successor's five-file change set.
- **Evidence:** the terse-effect writer scanned outside the candidate scope and
  rewrote one inherited helper in `PostgresDrizzle.service.ts`; the same pass
  reported other inherited manual findings but did not rewrite them. The
  unrelated change had to be identified and removed before verification.
- **Would have prevented it:** constrain repair writers to the declared Yeet
  change set, or require explicit opt-in before a repair tier edits clean paths.

## 2026-08-14 — bundled Actions inspector depended on a broken Python shim

- **Doing:** classifying PR #719's terminal Coverage Regression failure with
  the repository's GitHub Actions inspection workflow.
- **Evidence:** the bundled `inspect_pr_checks.py` entrypoint stopped before
  reading the PR because its `python` command resolved through an invalid
  application shim; direct authenticated `gh run view --log-failed` remained
  usable.
- **Would have prevented it:** ship the inspector with a verified interpreter
  entrypoint or preflight the configured Python shim before routing CI
  diagnosis through it.

## 2026-08-14 — Node coverage Glob shim ignored static scan roots

- **Doing:** admitting the nine-shard Coverage Regression candidate on PR
  #719.
- **Evidence:** run `31794013295`, job `94746974171`, failed after 22m26s.
  The Node coverage shim recursively walked the complete repository for every
  `Bun.Glob`, including statically rooted architecture and workspace patterns.
  Concurrent scoped Biome directories disappeared during those unrelated
  walks, producing `ENOENT` in repo-cli and an opaque glob failure in
  repo-utils; the same scans consumed hundreds of seconds.
- **Would have prevented it:** derive the scan root and maximum non-recursive
  depth from each glob pattern, and treat a directory that disappears during a
  recursive walk as an empty branch.

## 2026-08-14 — local full-shard replay depended on implicit CI state

- **Doing:** replaying the repaired nine-shard Coverage Regression path before
  publication.
- **Evidence:** the root coverage command without `CI=true` silently selected
  the ordinary unsharded ratchet even with full-run arguments; its banner was
  the only indication, and the run had to be cancelled after 38 seconds. The
  same command with CI state selected `coverage:full` and nine queues.
- **Would have prevented it:** expose an explicit local full-sharded flag or
  dedicated replay command instead of making the execution shape depend on an
  implicit environment variable.

## 2026-08-14 — stale project reference raced the cold coverage prebuild

- **Doing:** admitting the repaired nine-shard Coverage Regression head on PR
  #719.
- **Evidence:** run `31799253491`, job `94763099702`, failed after 1m27s when
  `@beep/ontology-config` reported `thunk.ts is not a module` and cascading
  missing `@beep/utils` exports. The exact merge ref then passed all 128 forced
  build tasks with zero cache hits in 1m03s. Its cold task trace showed
  `@beep/ontology-config` starting beside `@beep/utils`; an unused Schema
  project reference made that early task recursively build
  Schema -> Data -> Utils outside Turbo's package dependency order.
- **Repair proof:** with the stale reference removed, the same forced,
  zero-cache, concurrency-four build passed 128/128 tasks in 56.2s. The
  `@beep/ontology-config` task completed without recursing into Schema, Data,
  or Utils while Turbo continued scheduling those packages itself.
- **Would have prevented it:** keep package project references aligned with
  actual workspace dependencies so Turbo is the sole cross-package build
  scheduler and no independent `tsc -b` process writes the same referenced
  projects concurrently.

## 2026-08-14 — repaired long pole kept an unnecessary worker while the mixed tail missed admission

- **Doing:** admitting the repaired nine-shard Coverage Regression head on PR
  #719 against the under-20-minute live-fleet ceiling.
- **Evidence:** run `31802039933`, job `94772037908`, passed every coverage
  test and all 127 baseline comparisons in 21m39s. The repaired repo-utils
  shard drained in 2m15s, repo-cli in 13m48s, and the seven mixed queues
  controlled wall time at 14m55s-16m44s. Repo-utils still held two workers
  while the measured bottleneck lacked enough independent queues.
- **Would have prevented it:** reallocate worker capacity after the
  infrastructure repair's first live profile—one repo-utils worker plus an
  eighth mixed queue preserves the aggregate cap while targeting the actual
  tail.

## 2026-08-30 — the timing collector still cannot express the P3 live week

- **Doing:** collecting the representative post-merge week of required PR and
  push jobs for the P3 p95 proof after required fleet lanes moved into the
  reusable `Heavy` workflow.
- **Evidence:** `bun run beep ci lane-timings --help` still accepts only
  `--runs 1-100`. `LaneTimings.ts` reads the latest unfiltered repository-wide
  Actions runs from `actions/runs?per_page=<limit>` and emits rows without the
  workflow, event, head SHA, or run timestamps needed to select and audit an
  exact seven-day population. The live ruleset now spans both ordinary Check
  contexts and six `Heavy / ...` contexts, so the latest 100 repository-wide
  workflows are neither a stable week boundary nor a complete lane census.
- **Would have prevented it:** add workflow, event, since/until, and head-SHA
  filters; retain run provenance on every row; paginate beyond 100 runs; and
  emit successful attempt-one percentiles separately from attributed failures,
  cancellations, and reruns.

## 2026-08-30 — installed gh rejects paginated slurp with inline jq

- **Doing:** counting Check and Heavy workflow runs inside the bounded P3 week
  without writing raw Actions payloads to disk.
- **Evidence:** both `gh api --paginate --slurp ... --jq ...` calls stopped at
  argument validation with ``the `--slurp` option is not supported with `--jq`
  or `--template` `` before making the API request.
- **Would have prevented it:** document the installed CLI's composition rule in
  the evidence recipe, or make `gh api` support applying its jq expression to
  the slurped page array; the compatible fallback is `--slurp | jq`.

## 2026-08-30 — nested command interpolation stopped the census before launch

- **Doing:** launching the bounded 476-run job join through the JavaScript tool
  wrapper while retaining shell variables inside an `xargs` worker.
- **Evidence:** the wrapper evaluated the nested shell expression first and
  stopped with `ReferenceError: run_id is not defined`; no API request or
  census row ran.
- **Would have prevented it:** escape nested shell interpolation in JavaScript
  template strings, or pass long collection commands through an argument form
  that does not give two languages ownership of the same `${...}` syntax.

## 2026-08-30 — parallel job fetches corrupted the NDJSON aggregation stream

- **Doing:** repeating the 476-run join with compact failure/rerun output after
  the first result exceeded the tool transcript limit.
- **Evidence:** twelve concurrent `gh api | jq -c` workers wrote to one pipe;
  their buffered output interleaved and the final reducer stopped at `jq:
  parse error: Invalid numeric literal`. The API fetches themselves continued
  until the broken downstream pipe closed.
- **Would have prevented it:** give each worker an isolated result channel and
  perform an ordered merge, or make the repository collector own paginated,
  bounded-concurrency joins instead of composing raw concurrent stdout.

## 2026-08-30 — the P2-to-P3 manifest transition drifted the goals index again

- **Doing:** running the collected cheap gates after moving the packet's P2
  phase to complete and P3 to in progress.
- **Evidence:** `cheap-gates:goals-index` failed with `local goals/INDEX.md
  drifts from goals/*/ops/manifest.json` and named `bun run beep goals index
  --write` as the repair. The remaining cheap preflight gates continued.
- **Would have prevented it:** make the phase-transition writer regenerate the
  local goals projection atomically, or make the gate repair this deterministic
  ignored projection before comparison.

## 2026-08-30 — overlapping test-tsgo lanes shared one checkout temp path

- **Doing:** running the required affected CI check beside the collected cheap
  gates; both independently entered the repository-wide `test-tsgo` census.
- **Evidence:** the cheap-gates process failed with `Failed to write
  node_modules/.tmp/tsgo-test-checks/packages-tooling-library-codegen-kit.tsconfig.json`
  while the affected CI-lane process completed all 953 files plus the tsgo
  smoke check successfully.
- **Would have prevented it:** namespace `test-tsgo` temporary directories by
  invocation, or serialize this census within one checkout even when the outer
  commands do not use heavyweight admission.

## 2026-08-30 — queued publish had no durable resume handle

- **Doing:** waiting for the single publish-time full proof to receive machine
  admission after the evidence commit was created.
- **Evidence:** the live publish reported scheduler position three, then its
  observation handle returned `Unknown process id`. Current process and
  scheduler state contained neither the publish process nor its ticket, while
  the remote branch and PR were still absent. The retained Yeet verdict covered
  only the earlier cheap-gates run, so no admitted full proof had started.
- **Would have prevented it:** make queued publish sessions durable and
  reattachable across agent continuations, or persist a Yeet resume command
  that can prove whether admission and each later publish phase began before
  safely resuming from the first incomplete phase.

## 2026-08-30 — admission wait ended at a second repository lock

- **Doing:** resuming only the missing merge-preview parity phase after an
  interrupted publish had already passed cheap-gates and pre-push.
- **Evidence:** `bun run beep yeet verify --ci-parity` remained in scheduler
  position three for 1,729 seconds, then exited before parity with `Another Yeet
  full proof for this repository is active.` The machine admission ticket and
  repository origin lock were both healthy, but they serialized independently,
  turning one wait into a terminal second-lock refusal.
- **Would have prevented it:** make origin-lock availability part of scheduler
  admission eligibility, or keep the admitted command waiting on its live
  origin owner while preserving queue position instead of failing after the
  machine-budget wait has completed.

## 2026-08-30 — publish monitor treated pending checks as a failed lane

- **Doing:** completing the one admitted `yeet publish --pr --monitor` cycle
  after the exact head had been pushed and PR #930 had opened.
- **Evidence:** the full pre-push and CI-parity lanes passed, but
  `monitor:02-pr-checks-watch` exited after 964 ms while the status summary
  reported 17 required checks, zero failing, and ten pending. The verdict still
  labeled the monitor lane failed and proposed rerunning the Nix lane even
  though Nix was pending rather than failed.
- **Would have prevented it:** keep the monitor attached while required checks
  are pending, and derive repair commands only from terminal failing required
  contexts rather than from a generic nonzero pending-check exit.

## 2026-08-30 — combined post-merge fetch lost the base tracking ref

- **Doing:** proving PR #930 merged before cleaning its deleted remote topic
  ref, while refreshing `origin/main` for the ancestry check.
- **Evidence:** a single fetch requested both the live main ref and the already
  deleted topic ref; it stopped with `couldn't find remote ref`, after which a
  main-only prune fetch failed with `cannot lock ref` because `origin/HEAD`
  pointed at the now-missing `origin/main`. The configured origin fetchspec
  restored `origin/main` to merge commit `8adba76f`, and the guarded ancestry
  check then passed.
- **Would have prevented it:** fetch the durable base independently from an
  optional topic ref, confirm the topic with `ls-remote`, and prune only that
  exact tracking ref after the base ref and merge ancestry are proven.

## 2026-09-03 — prior CI-economics memory recap was missing

- **Doing:** recovering the prior P2/P3 evidence context before reproducing the
  current-ruleset census and signing the next repair decision.
- **Evidence:** the durable memory registry named a CI-lane-economics rollout
  summary, but that referenced file was absent from the rollout-summary
  directory; only the older August 13 census recap was present.
- **Would have prevented it:** validate registry targets when producing durable
  memory summaries, or retain the packet-local evidence as the only canonical
  handoff pointer.

## 2026-09-03 — Actions job logs require explicit escape-sequence consent

- **Doing:** fetching a representative p90-tail job log to extract Turbo task
  counts, cache outcomes, and the package-level long poles.
- **Evidence:** `gh api .../actions/jobs/<id>/logs` refused to emit the log
  because it contains terminal escape sequences and left the redirected raw
  file empty; the diagnostic requires `--allow-escape-sequences`.
- **Would have prevented it:** make the packet's log-collection recipe include
  the explicit flag, or provide a structured Turbo-summary artifact that avoids
  terminal control data entirely.

## 2026-09-03 — historical PR heads no longer equal their associated PR head

- **Doing:** checking whether each representative tail wave changed `bun.lock`
  or root configuration by comparing its head SHA with the PR base SHA.
- **Evidence:** the commits-to-pulls endpoint associated several historical
  commits with a PR whose current `head.sha` had advanced, so an exact-head
  predicate left 14 of 29 selected heads without a base even though the PR
  association was still present.
- **Would have prevented it:** retain the run-time PR number and base SHA in the
  census corpus, or archive a per-run compare receipt before the branch head can
  advance or disappear.

## 2026-09-03 — hosted-runner disk documentation does not describe live geometry

- **Doing:** deciding whether Lint and Test Unit can safely avoid destructive
  image cleanup from their measured disk headroom.
- **Evidence:** GitHub documents 14 GB SSD for standard Ubuntu runners, while
  every one of the 87 current tail logs reported a 145 GiB root with at least
  86 GiB free before cleanup; the cleanup reclaimed 21–22 GiB. The published
  capacity cannot establish a safe unconditional skip for this live image.
- **Would have prevented it:** expose a stable runner-image free-space
  guarantee or make the workflow gate cleanup from its own pre-step `df`
  census, retaining the current cleanup below an evidence-backed threshold.

## 2026-09-03 — manifest evidence update again drifted the goals index

- **Doing:** verifying packet bookkeeping after adding the three P3 research
  reports and signed repair status to the initiative manifest.
- **Evidence:** `bun run beep goals index --check` failed with `local
  goals/INDEX.md drifts from goals/*/ops/manifest.json` even though
  `goals doctor` had already reported no blocking findings.
- **Would have prevented it:** make manifest-changing packet commands update
  the deterministic goals projection atomically, or have `goals doctor`
  surface projection drift before a separate index check.

## 2026-09-03 — architecture gate cannot validate a plain role-file addition

- **Doing:** running the required architecture gate before adding the CI lane
  partition-table role beside the existing lane command.
- **Evidence:** `bun run beep architecture` only listed subcommands, while
  `bun run beep architecture check` exited with `Missing required flag:
  --file`; the check accepts only a previously emitted architecture operation
  plan and has no mode for validating an ordinary role file.
- **Would have prevented it:** document the applicable command for a plain
  role-file addition, or add an architecture check mode that validates the
  live source topology without requiring a generated mutation plan.

## 2026-09-03 — bun test cannot initialize the Effect Vitest suite

- **Doing:** running the first focused partition-table proof with the packet's
  permitted `bun test packages/tooling/tool/cli/test/ci-lane.test.ts` command.
- **Evidence:** Bun's test runner failed before test collection inside
  `@vitest/runner` with `TypeError: undefined is not an object (evaluating
  'runner.config')` at the first `@effect/vitest` layer suite.
- **Would have prevented it:** route `@effect/vitest` files through the repo's
  Vitest configuration by default, or make the documented Bun fallback reject
  incompatible suites with a direct diagnostic.

## 2026-09-03 — the threaded fallback conflicts with command-test cwd isolation

- **Doing:** running both required focused suites with the sandbox-safe Vitest
  thread pool after the Bun runner failed during suite initialization.
- **Evidence:** all 58 collected CI-lane tests passed, but three pre-existing
  command tests failed at their temporary-repository setup with
  `process.chdir() is not supported in workers`.
- **Would have prevented it:** make command tests pass an explicit working
  directory instead of mutating process-wide cwd, or document a mixed proof
  command that uses threads only for suites without cwd isolation.

## 2026-09-03 — Turbo has no base flag for affected selection

- **Doing:** proving all five PR-shaped partitions with the signed
  `--affected --base origin/main` lane invocation.
- **Evidence:** the CLI initially forwarded both shape arguments into Turbo
  2.10.12, which rejected every dry run with `unexpected argument '--base'
  found`; the existing lane contract carries the base to Turbo through
  `TURBO_SCM_BASE` while forwarding only `--affected`.
- **Would have prevented it:** distinguish the outer `beep ci lane --base`
  flag from Turbo's environment-only base override in the implementation
  constraint and command example.

## 2026-09-03 — only does not suppress same-name task dependencies

- **Doing:** running the first forced Lint partition after its 134-task union
  proof selected the committed 67-package `lint-a` bin.
- **Evidence:** `turbo run lint --only --filter=@beep/colors` planned seven
  tasks, including six transitive `^lint` dependencies; the 67-filter forced
  run expanded to 106 tasks. In contrast, `turbo run @beep/colors#lint --only`
  planned exactly one task, and two explicit package task ids planned exactly
  two while retaining their package filters.
- **Would have prevented it:** make the Turbo guidance distinguish generic
  task names from package-qualified task ids when `dependsOn: ["^lint"]` is
  present, and include a dry-run exact-cardinality assertion in the shard spec.

## 2026-09-03 — managed sandbox blocks libpff symlink targets

- **Doing:** running the forced 67-package `unit-b` shard to prove its exact
  execution set and complete the three-bin Test Unit runtime proof.
- **Evidence:** the shard selected exactly 67 tasks, then two existing
  `@beep/libpff` tests failed with `EROFS: read-only file system` while creating
  symlinks whose targets were under `/var/tmp` and the external Bun install.
- **Would have prevented it:** provide the unit-shard proof in a native runner
  with writable test fixture targets, or make the libpff fixtures place their
  external-target substitutes beneath the workspace-approved temp root.

## 2026-09-03 — inherited schema export break blocks package verification

- **Doing:** running the required `@beep/repo-cli` package verifier after the
  focused shard contracts and runtime union proofs passed.
- **Evidence:** docgen passed, but the audit failed because
  `@beep/schema/Unknown` does not currently export `UnknownFromJsonString`;
  the same diagnostic appears across many untouched repo-cli files, and the
  pre-repair `CiLane.ts` already imported that symbol.
- **Would have prevented it:** keep the schema package and repo-cli consumer
  branch heads synchronized, or gate scoped work on a baseline package audit
  before creating a new failure-inbox row for inherited compiler failures.

## 2026-09-03 — managed sandbox blocks the Yeet base refresh

- **Doing:** running the canonical Yeet cheap-gates tier after the focused,
  partition, package, and workflow proofs.
- **Evidence:** `bun run beep yeet verify --tier cheap-gates` exited 255 before
  any quality gate because its mandatory `git fetch` could not update the
  sandbox's read-only `.git` metadata.
- **Would have prevented it:** run the canonical operator in a profile with
  writable Git metadata, or provide an explicitly offline verification mode
  that accepts a previously refreshed base ref.

## 2026-09-03 — package audit asserted a bare lint label that a live 1Password session rewrites

- **Doing:** running the required `beep quality package-verify @beep/repo-cli` handoff proof
  for the shard implementation on a workstation with a usable `op` session.
- **Evidence:** the audit's Vitest pass failed one untouched test,
  `keeps running repo-wide root lint policy checks after aggregate lint fails`, with
  `expected [ 'lint (op run)' ] to deeply equal [ 'lint' ]`; the same test passed once `op`
  was removed from `PATH`, and Yeet's own proof lanes never hit it because they run with
  `CI=true`.
- **Would have prevented it:** stub the secret-session predicate in the test or assert the
  label prefix, so the audit's verdict does not depend on whether the machine holds a
  1Password session.

## 2026-09-03 — stale schema build output masqueraded as new type errors

- **Doing:** running the package audit after cutting the branch from a moved `origin/main`
  without rebuilding dependency outputs.
- **Evidence:** `tsgo` reported `Module '"@beep/schema/Unknown"' has no exported member
  'UnknownFromJsonString'` across untouched CLI files; a
  `turbo run build --filter="@beep/repo-cli^..."` cleared every error in 24 seconds.
- **Would have prevented it:** make the package audit rebuild, or at least fingerprint,
  the dependency outputs it type-checks against, so a moved base cannot present as a
  branch regression.

## 2026-09-03 — a well-tested feature tripped a single-file coverage floor

- **Doing:** adding deterministic partition proof and execution tests after the scoped
  coverage ratchet rejected the CI lane economics repair.
- **Evidence:** the partition feature already had table-law and workflow-shape tests, but
  concentrating its runtime implementation in `CiLane.ts` lowered that file's committed
  branch, function, line, and statement rows even though package-level coverage remained
  broad.
- **Would have prevented it:** require end-to-end execution-path tests in the same change
  whenever a large runtime path is added to a file with a high committed per-file floor,
  and show the projected per-file delta before pre-push.

## 2026-09-03 — package verification used a sandbox-read-only uv cache

- **Doing:** running the required `@beep/repo-cli` package verifier after restoring the
  partition execution coverage row.
- **Evidence:** build, typecheck, 2,819 tests, and docgen passed, then the Python audit
  stopped because `uv` could not create a temporary lock beneath `~/.cache/uv`, which is
  read-only in the managed workspace profile.
- **Would have prevented it:** have the package verifier route `UV_CACHE_DIR` to the
  workspace-approved temporary root when the default user cache is not writable.

## 2026-09-03 — package verification hit a nondeterministic tmpfs reference probe

- **Doing:** rerunning the required `@beep/repo-cli` package verifier with its Python
  cache redirected to the writable temporary root.
- **Evidence:** the audit's earlier 146-file run passed the tmpfs suite, but the rerun
  observed `refCount` 0 instead of a live file-descriptor reference; the exact failing
  test passed immediately in isolated single-worker reproduction.
- **Would have prevented it:** make the tmpfs live-reference fixture wait for the
  descriptor to become visible before asserting, or retry the reference census within a
  small deterministic bound.

## 2026-09-03 — base-freshness overlap check overflowed on a busy main

- **Doing:** publishing the verified shard head with `yeet publish --push-only
  --reuse-verified --pr --monitor` after a full local proof, while `origin/main` had
  advanced 17 commits during that proof.
- **Evidence:** publish stopped before pushing with `git diff --name-only -z
  <merge-base>..origin/main output exceeded the repo-run capture limit`; main's window
  touched 5,269 paths (exploration and time-to-certainty docs), none overlapping the
  branch, so the guard failed on volume rather than on a real conflict.
- **Would have prevented it:** intersect the branch's changed paths with the base delta
  through git (`git diff --name-only base...head` against a pathspec) or stream the
  listing, instead of capturing the whole base delta into a bounded buffer.

## 2026-09-03 — a lane-proof reuse assertion flaked under the contended full proof

- **Doing:** re-proving the merged shard head with `yeet verify` after `origin/main`
  advanced during the previous proof.
- **Evidence:** the test-unit and coverage lanes both failed on one untouched test,
  `quality-tasks.test.ts` "invalidates a lane proof when the property-test run floor
  increases", with `expected [ 'passed' ] to deeply equal [ 'reused' ]`; the same test
  passed in isolation immediately afterwards (1 passed, 170 skipped), and the coverage
  lane reported no ratchet regression of its own.
- **Would have prevented it:** make the reuse assertion independent of wall-clock or
  filesystem timing under load (deterministic proof fingerprints in the fixture), or let
  the proof rerun a single failed test file before failing two lanes on it.

## 2026-09-03 — base-freshness overlap check overflowed on a busy main

- **Doing:** publishing the verified shard head with `yeet publish --push-only
  --reuse-verified --pr --monitor` after a full local proof, while `origin/main` had
  advanced 17 commits during that proof.
- **Evidence:** publish stopped before pushing with `git diff --name-only -z
  <merge-base>..origin/main output exceeded the repo-run capture limit`; main's window
  touched 5,269 paths (exploration and time-to-certainty docs), none overlapping the
  branch, so the guard failed on volume rather than on a real conflict.
- **Would have prevented it:** intersect the branch's changed paths with the base delta
  through git (`git diff --name-only base...head` against a pathspec) or stream the
  listing, instead of capturing the whole base delta into a bounded buffer.

## 2026-09-03 — hosted-log inspection assumed a writable user cache

- **Doing:** attributing the failed hosted JSDoc Ratchet job on PR #982 after the
  supplied log excerpt proved empty.
- **Evidence:** `gh run view --job <job> --log` stopped before reading the completed
  job with `creating cache entry: open ~/.cache/gh/run-log-<run>.zip: read-only file
  system` in the managed workspace profile.
- **Would have prevented it:** let `gh run view` honor a workspace-approved cache
  directory automatically, or make the log command stream the archive without first
  writing beneath the user cache.

## 2026-09-03 — a concurrent base merge invalidated a long coverage proof

- **Doing:** running the requested full `@beep/repo-cli` coverage ratchet after the
  focused shard-repair tests passed.
- **Evidence:** the 12-minute coverage run began on head `1e87340074`; while it was
  active, the orchestrator committed the repair and merged current `origin/main`,
  advancing the checkout to `26d90f4417`. The run then failed six unrelated tests
  whose source, fixtures, and built exports came from the moving pre/post-merge graph.
- **Would have prevented it:** hold the checkout head stable for the duration of a
  heavyweight proof, then merge or commit only after its subprocess exits.

## 2026-09-03 — concurrent coverage lanes shared a destructive reports directory

- **Doing:** rerunning the requested `@beep/repo-cli` coverage ratchet against the
  stable post-merge head.
- **Evidence:** Vitest stopped after 73 seconds because
  `packages/tooling/tool/cli/coverage/.tmp/coverage-4.json` disappeared, reporting
  that something removed the coverage directory and warning against simultaneous
  Vitest runs with the same `coverage.reportsDirectory`.
- **Would have prevented it:** assign every admitted coverage lane a unique reports
  directory and merge summaries afterward, or serialize coverage ownership with a
  checkout-scoped lease.

## 2026-09-03 — main's skipped intermediate push proofs exported two red ratchets

- **Doing:** proving an unrelated PR after merging the latest `origin/main` burst from
  #967 through #977.
- **Evidence:** hosted merge-commit checks inherited both `@beep/html` coverage below
  its committed function and line floors and one added JSDoc root-package import; the
  burst's intermediate push runs had been skipped, so the unrelated PR had to repair
  both regressions in-branch before its own checks could pass.
- **Would have prevented it:** require the coverage and JSDoc ratchets to finish on the
  exact main-bound merge commit for each burst PR, even when intermediate push runs are
  intentionally skipped.

## 2026-09-03 — the requested gh mise shim was absent

- **Doing:** reading the live required contexts from ruleset `10240248` before
  implementing the fail-closed admission census.
- **Evidence:** the requested `~/.local/share/mise/shims/gh api ...` probe
  stopped before launch with `no such file or directory`; `command -v gh`
  resolved `/usr/bin/gh`, while the sibling Bun mise shim was present.
- **Would have prevented it:** provision a managed `gh` shim beside the Bun
  shim, or document that repo tooling should resolve `gh` from `PATH` when the
  managed shim is absent.

## 2026-09-03 — the admission ruleset now has an eighteenth context

- **Doing:** verifying the live required-context cardinality that the admission
  census must fail closed against.
- **Evidence:** `gh api repos/{owner}/{repo}/rules/branches/main` returned
  ruleset `10240248` with 18 unique required contexts; `JSDoc Ratchet` is the
  addition to the packet's signed 17-context population.
- **Would have prevented it:** coordinate required-context changes with active
  timing packets, or version the expected population and its effective date so
  an admission week cannot begin against an unratified denominator.

## 2026-09-03 — Bun's built-in test runner hung after scoped Effect assertions

- **Doing:** proving the legacy and new lane-timing collectors with their
  injected process and GitHub client layers.
- **Evidence:** `bun test .../ci-lane-timings.test.ts` reached every assertion
  but timed out while closing the two scoped-layer tests; the canonical
  `bunx --bun vitest run .../ci-lane-timings.test.ts` completed all 23 tests
  successfully in about four seconds.
- **Would have prevented it:** make focused-test recipes name Vitest explicitly
  for `@effect/vitest` suites, or teach the Bun runner to close Effect scoped
  layers with the same lifecycle semantics.

## 2026-09-03 — raw hundred-run pages exceeded the shared capture bound

- **Doing:** auditing the paginated admission collector against a prior busy
  representative week before declaring its memory behavior reproducible.
- **Evidence:** one unprojected 100-run Actions response was 1,265,684 bytes,
  above the repo command capture's 512 KiB limit; schema-field projection reduced
  the same page to 14,838 bytes.
- **Would have prevented it:** require API collectors that use bounded subprocess
  capture to project remote payloads to their decode schema before stdout.

## 2026-09-03 — the coverage proof could not use the canonical runtime root

- **Doing:** running the requested full `@beep/repo-cli` coverage ratchet in the managed
  workspace profile.
- **Evidence:** 24 Yeet proof-lock tests failed with `EROFS: read-only file system` while
  creating lock directories beneath `~/.beep/runtime`; the canonical runtime-root
  implementation intentionally ignores temporary-directory environment overrides.
- **Would have prevented it:** consistently provide the repository's test runtime-root
  layer to proof-lock tests, or admit coverage in a profile where the canonical runtime
  directory is writable.

## 2026-09-03 — minted coverage floors and a Docker-less fleet runner blocked a test-only PR

- **Doing:** driving PR #998 (the admission census command) to mergeable after its own
  coverage rows were restored with tests.
- **Evidence:** the hosted `Heavy / Coverage Regression` lane failed twice with identical
  numbers on head `1f99091ccf`: `QualityScheduler.ts` 92.63/92.39/86.87/88.05 against floors
  92.85/92.82/87.5/88.67 that a local regeneration on main (#990) minted above what hosted
  runs reproduce, and `test-utils/SqlTest.ts` 53.76/52.79/56.6/34.1 against 66.3/65.73/58.49/46.51
  because 5 of 16 tests are Testcontainers-backed and skip on the PR fleet runner without Docker.
  PR lanes keep main's floors authoritative, so no in-branch baseline change can clear a row.
- **Would have prevented it:** mint baseline rows only from hosted measurements (or reject a
  regenerated row that exceeds the last hosted value), and make coverage-bearing test kits
  Docker-independent or exclude container-gated tests from the ratcheted row.

## 2026-09-12 — post-window live rules changed the admission census population

- **Doing:** reproducing the P3 census after a post-window ruleset change;
  the census fails closed because the live population no longer represents
  the admission window.
- **Evidence:** `bun run beep ci lane-timings --window --since 2026-09-04T00:00:00Z --until 2026-09-11T00:00:00Z --event pull_request`
  failed with `Ruleset 10240248 must expose exactly 18 required contexts; observed 17.`
- **Would have prevented it:** resolve the population from the latest ruleset
  history version strictly before the window's exclusive end, retaining the
  ratified exact-18 assertion.

## 2026-09-21 — one transient TLS failure aborted the whole admission census

- **Doing:** running the canonical P3 census,
  `beep ci lane-timings --window --workflow check.yml --event all --since 2026-09-04T00:00:00Z --until 2026-09-11T00:00:00Z --markdown`,
  to ratify the admission week.
- **Evidence:** after several minutes of pagination the command exited 1 with
  `gh api repos/{owner}/{repo}/actions/runs/34317537061/jobs?filter=all&per_page=100&page=1 exited 1: local error: tls: bad record MAC`;
  every page fetched before it was discarded and the census had to restart from
  the first run page.
- **Would have prevented it:** retry idempotent `gh api` page fetches on
  transport errors (bounded backoff) inside the lane-timings collector, or
  checkpoint fetched pages to the scratchpad so a rerun resumes instead of
  restarting.

## 2026-09-22 — Fable-only Workflow children ran the repair train

- **Doing:** launching the Test Unit shard, refs-check listing, and packet lanes
  for the window-2 repair path as native Workflow children.
- **Evidence:** every child ran on Fable as a one-off operator override of the
  `AGENTS.md` volume-pool order (Codex, then Cursor, then hold); the doctrine
  itself is unchanged and no pool check preceded the launch.
- **Would have prevented it:** a pool-aware Workflow launcher that reads the
  Codex and Cursor remaining-quota floors and picks the lane model before
  `agent()` is called, so an override is an explicit flag rather than a default.

## 2026-09-22 — refs-check per-row flood truncated two hosted Lint Policy logs

- **Doing:** attributing the hosted `Lint Policy` reds on #1178 and #1186
  before the window-2 verdict could be signed.
- **Evidence:** `knowledge refs --check` printed one line per non-verified
  observation row; the job log hit the viewer's truncation limit before the
  `[beep-cli]` step summary, so each red cost a second attribution round
  (download the raw log, grep `[beep-cli]` and `failed`) before the
  environment-only conclusion held.
- **Would have prevented it:** the quiet listing PR (#1194): non-verified
  observation classes are counted, not listed, in `--check` output while the
  gate's exit semantics stay byte-identical.

## 2026-09-22 — the beep-ec2-heavy fleet runner died mid-step on Lint Policy

- **Doing:** driving #1186 to merge-ready while its `Lint Policy` job ran on
  the `beep-ec2-heavy` fleet group.
- **Evidence:** the job ended with the step conclusion `null` and no
  `[beep-cli]` failure line; the runner lost communication with the service
  mid-step. Attributed environment-only and cleared with one
  `gh run rerun <runId> --failed`.
- **Would have prevented it:** a fleet-runner liveness watchdog that requeues a
  job whose step conclusion is `null`, so the rerun does not wait on a human
  attribution pass.

## 2026-09-22 — the partition model could not split one package task

- **Doing:** re-sharding `Test Unit` after window 2 showed the `repo-cli` shard
  as the critical path (cold p50 1195 s for one package task, 217 test files).
- **Evidence:** `CiLanePartition` bins whole package names, so the LPT
  rebalance had no unit smaller than `@beep/repo-cli#test`; merging the four
  small bins instead lands at 1214 s / 1130 s cold and moves the breach rather
  than removing it (`research/repair-decision-2.md`).
- **Would have prevented it:** the optional `shard {index,total}` field on the
  partition (#1195), forwarding `--shard=i/n` as a Turbo pass-through so one
  package task can occupy several bins with the proof invariants enforced.

## 2026-09-24 — the goal launcher fired five days before window 3 closes

- **Doing:** executing `GOAL.md` for the window-3 admission census after the
  repair train merged (#1195 2026-09-22T12:49Z, #1194 2026-09-22T16:34Z).
- **Evidence:** the first complete half-open UTC week after the last merge is
  `2026-09-23T00:00:00Z` → `2026-09-30T00:00:00Z`, so a session launched at
  2026-09-24T22:09Z could only preview (`--until 2026-09-24T22:00:00Z`,
  exit 0). `GOAL.md` and `PLAN.md` still read "#1194 in flight" and named no
  window dates; the session hand-off had guessed a Monday-aligned week
  (2026-09-28 → 2026-10-05) that the packet's own rule does not produce.
- **Would have prevented it:** pinning the window bounds and the earliest
  census time in `GOAL.md` at retarget time (done in this lane), and a
  `--window` guard in `beep ci lane-timings` that refuses an `--until` in the
  future or a span shorter than seven days unless `--preview` is passed, so
  a partial run can never be mistaken for an admission. Both guards ship in
  #1219 after review: the pinned bounds, and the `--preview` flag whose
  banner marks every partial read as one.

## 2026-09-25 — the effect-vitest inventory ratchet keyed the guard tests by line

- **Doing:** running `yeet verify` on the `--preview` guard commit for #1219
  before the until-ready monitor could reach closeout.
- **Evidence:** `lint:effect-vitest` failed with "7 new finding(s)" in
  `packages/tooling/tool/cli/test/ci-lane-timings.test.ts`: the helpers
  inserted above the existing tests shifted every line-keyed row (73 ids
  rewritten), and the five new tests reuse the file's per-test
  `provideScopedLayer(windowGithubLayer(commands))` idiom because the fake
  GitHub layer closes over a per-test command log, so `it.layer` once per file
  cannot express it. `bun run beep lint effect-vitest --write` after review;
  no other file's rows moved.
- **Would have prevented it:** keying inventory rows by symbol and ordinal
  within the enclosing test rather than by line, so an insertion above existing
  rows is a no-op, and letting a file-level harness annotation declare the
  per-test-layer design as accepted so only genuinely new idioms count.

## 2026-09-25 — the window TSV carries no shard durations, so the halves need a second collector

- **Doing:** preparing the window-3 census so the admission report can show
  the `repo-cli-1` / `repo-cli-2` halves separately, as `GOAL.md` asks
  since #1219.
- **Evidence:** `beep ci lane-timings --window --workflow check.yml --event
  all --since 2026-09-23T00:00:00Z --until 2026-09-30T00:00:00Z --tsv
  --preview` (1,305 rows) lists the four `Test Unit (…)` shards only in the
  `pickup` population with an empty `durationSeconds`; the `duration`
  population carries the lane aggregates (`Test Unit`, `Lint`, `Lint
  Policy`) only, and `--markdown` has no per-job rows at all. The halves had
  to come from `gh api repos/beep-effect/beep-effect/actions/runs/<id>/jobs`
  for each of the 52 attempt-one successful runs (200 shard rows), filtered
  to `run_attempt == 1` and `conclusion == success`, with nearest-rank
  percentiles computed by hand (repo-cli-1 p95 717 s, repo-cli-2 681 s on the
  09-25 preview).
- **Would have prevented it:** emitting shard rows with their own
  `durationSeconds` in the window TSV (a `shard` population, or filling the
  field on the existing pickup rows) and a per-shard table in `--markdown`,
  so one census run reports the halves the packet asks for.

## 2026-09-25 — the goal launcher has no blocked-until state, so a date-gated goal loops

- **Doing:** closing out #1219 (merged 2026-09-25T04:53Z, lane retired) and
  continuing the packet, whose only remaining step is the window-3 census on
  or after 2026-09-30T00:00Z.
- **Evidence:** the goal launcher's completion hook re-evaluates "follow
  `GOAL.md`" after every stop and reports the census unexecuted, while the
  guard from #1219 refuses the command (`--until 2026-09-30T00:00:00.000Z is
  in the future`, exit 1), so the session can neither satisfy the hook nor
  legitimately act. Workaround: a one-shot scheduled task for
  2026-09-30T01:00Z carrying the exact command and the halves recipe.
- **Would have prevented it:** a `GOAL.md` convention for "blocked until
  <instant>" that the launcher honours by exiting cleanly and re-firing at
  that instant, so a date-gated goal is scheduled rather than looped.

## 2026-10-01 — a mid-window ruleset change stopped the window-3 census

- **Doing:** running the window-3 admission census (`--since
  2026-09-23T00:00:00Z --until 2026-09-30T00:00:00Z`, no `--preview`) from
  the scheduled launcher.
- **Evidence:** the command exited 1 with `Ruleset 10240248 version 50918272
  is not a ratified admission population.` `gh api
  repos/beep-effect/beep-effect/rulesets/10240248/history` shows version
  `50918272` effective 2026-09-25T14:46:59.802Z, removing `Heavy / Lint
  Policy` (16 contexts). No packet, PR or ledger entry recorded the change, so
  the census only found it when the window had already closed. The census
  takes its population from the version in force at `--until`, so window 3
  straddles two populations: 17 contexts for its first 2.6 days and 16 after.
- **Would have prevented it:** a ruleset-change hook (or a nightly `gh api`
  diff in the research routine) that writes a ledger row and a
  ratification prompt whenever ruleset `10240248` gains a history version,
  plus a `--window` warning when a population change falls inside the window
  instead of only resolving the version at its end.

## 2026-10-14 — input from stacked-pr-adoption: two non-required Heavy lanes dominate PR Heavy cost

- **Doing:** the `explorations/stacked-pr-adoption` align session
  (2026-10-13) measured where PR Heavy runner-minutes go, then ruled
  (`non-required-heavy-lanes` in that packet's `DECISIONS.md`) that this
  goal owns the finding as an input to its next repair decision.
- **Evidence:** window 2026-09-29..10-13, PR heads only, Heavy jobs with a
  runner (that packet's `RESEARCH.md`, 2026-10-13 refresh):
  - Heavy / Coverage Regression and Heavy / Lint Policy, both dropped
    from the required set (09-12 and 09-25), took 19,838 of 31,347 PR
    Heavy runner-min (63%).
  - Of 86 failing `check.yml` `main` push runs, 68 failed Coverage
    Regression and 57 failed Lint Policy; only 41 had a required context
    failing.
  - On the whole-run basis the E8 merge-queue gate reads 23.2%
    non-cancelled success. With all required checks green it reads 63.4%.
    These two lanes account for most of the gap.
- **Opportunity:** decide where the two lanes run: on every PR as today,
  on `main` pushes only, nightly, or path-scoped. Weigh the coverage
  ratchet's per-PR baseline attribution. Per repair decision 3 ruling 6,
  start any change only after window 4 is censused, so the governor's
  attribution stays clean.

## 2026-11-02 — a serial producer loop and 44 hash-placed packages hid behind the Test Unit p95

- **Doing:** attributing the window-4 preview's `Test Unit` 44m27s p95.
- **Evidence:** job 124673581997 (unit-a) ran 86 `ci:test:<package>` steps
  whose busy-sum equals the 26.4-minute span at a maximum concurrency of 1;
  `runCompoundCoverageSteps` passed no `concurrency` to `Effect.forEach`
  while the lane's own turbo shape says `--concurrency=2`. The same log's
  `test-unit default placements` line listed 44 packages the curated table
  never named, including the three heaviest (`@beep/markdown` 168 s,
  `@beep/repo-workspaces` 111 s, `@beep/repo-ai-metrics` 92 s), so the
  1,214 s weights described bins that had grown to 1,587 s and 1,355 s.
- **Would have prevented it:** a census column for the default-placement
  count (the lane already prints the line) and a per-package duration
  artifact the re-bin can read instead of scraping job logs.

## 2026-11-02 — the Lint breach was already fixed elsewhere the same morning

- **Doing:** timing a cold `biome check .` per package to size a lint
  re-shard.
- **Evidence:** 31 s for 51 files on a hosted runner, 74 CPU-seconds
  locally; the cause was the project-domain rule `noDeprecatedImports`
  forcing a whole-repository scan per invocation. #2526 (`3ceb6833db`)
  had removed it hours earlier under a different packet (quality speed
  audit); the first cold `main` lint shard after it took 31 s for 92 tasks.
  A local worktree nested under `.claude/worktrees` reproduces a separate
  60 CPU-second crawl of the primary clone (biome resolves the VCS root
  above the worktree's `.git` file), which misled the first hour of
  attribution.
- **Would have prevented it:** reading the day's merged `main` commits
  before measuring, and a biome `files.includes` force-ignore for
  `.claude/worktrees` that holds in nested worktrees (the primary clone's
  negation does not apply when the worktree is the project root).
## 2026-11-02 — eight unratified ruleset versions and a 1000-run listing cap

- **Doing:** restarting P3 after a month idle: re-measuring the newest
  seven-day window with the canonical `beep ci lane-timings --window` command.
- **Evidence:** `gh api repos/beep-effect/beep-effect/rulesets/10240248/history`
  lists eight versions after the ratified `50918272`, four of which changed
  the required population (`Knip` out 10-14, `beep-reviewer` in 10-14 and out
  10-27, `Heavy / Effect Diagnostics` in 10-15 and out 10-27). None has a
  packet, ledger or PR entry; the census would have failed closed by name on
  the first run, as it did on 2026-10-01. Separately, `gh api --paginate
  .../actions/workflows/check.yml/runs?created=2026-10-27T10:00:00Z..2026-11-03T10:00:00Z`
  returned 1,000 of a reported 1,202 runs: the Actions listing stops at 1,000
  regardless of paging, and the census pager would have ended with
  `pagination ended after 1000 of N runs`.
- **Would have prevented it:** the ruleset-change hook asked for on
  2026-10-01 (still absent); the census now halves any span whose listing
  exceeds 1,000 runs (same PR as the 15-context ratification), so the cap
  cannot stop a busy week again.

## 2026-11-08 — the coverage comparison hid why it refused its artifacts

- **Doing:** replaying run 42450593133's real coverage artifacts through
  `beep ci lane coverage --compare-only` to test the ep50 claim that the lane
  measured law-practice from partial shard lcov (it does not; #2942 had already
  recorded those floors).
- **Evidence:** the refusal printed only `[ci] Coverage producer artifacts are
  incomplete or failed regression comparison.`; `CiCommandError.mapError` kept
  the reason in `cause`, which `reportCiCommandError` never prints. Reading the
  reason took a debug patch in a throwaway checkout, and each following refusal
  (`package assignment differs`, a Node 22/24 discovery mismatch, `stale source
  census`, the last caused by the patches themselves) cost a discovery run of
  about 80 s. That cost more than the fix, a few lines in `CiCoverage.ts`.
- **Would have prevented it:** carrying the reason in the message, as this
  receipt's PR does. A documented way to replay hosted artifacts locally would
  also have helped: the checks pin the runner's exact Node version, and this
  replay could only pass by relaxing them, so it proved floors and arithmetic
  rather than a clean lane pass.


## 2026-11-09 — a stale lane install turned final-check's full coverage red

- **Doing:** `yeet final-check` for the tier-1 coverage efficiency PR (local
  `--affected` default, refreshed shard weights). The affected planner
  escalated to the full sharded path because the coverage tooling under
  `packages/tooling/tool/cli/src/commands/Quality/` is a global coverage input,
  so the gate ran all ten shards: 37 minutes under load about 45.
- **Evidence:** nine shards green; shard-4 red on exactly one test,
  `packages/tooling/policy-pack/repo-configs/test/EffectTsgoEffectFnPolicy.test.ts`
  (`tsrs --version ... expected ... to contain '+effect-tsgo.0.67.5'`). The
  worktree had merged `origin/main` with the #2994 dependency bump but its
  `node_modules` still held `@effect/tsgo` 0.67.4; `bun install
  --frozen-lockfile` and a scoped `bun run coverage --
  --filter=@beep/repo-configs` were green in under three minutes. The red cost
  one 37-minute full run and a `--skip coverage` on the receipt instead of a
  passing gate.
- **Would have prevented it:** a merge-main step that re-installs when the
  lockfile changed (or a final-check preflight that compares the lockfile's
  pinned toolchain versions against the installed binaries before launching
  a 30-minute coverage replay), and a version-pin test that reads the pin
  from the lockfile instead of asserting a literal.

## 2026-11-13 — a saved plan refused six grants after creating the pool

- **Doing:** applying the shard overflow pool to `infra/ci-runners` from a reviewed saved plan
  (142 creates).
- **Evidence:** `pulumi up --plan` created 136 resources, then failed six KMS grants with
  `violates plan: dependencies changed: added …ci-shard-overflow-controller`. #3275 had made
  those grants wait on the module so that the preview could run at all; the dependency exists only
  once the module does, so the plan could not record it. A second saved plan held exactly the six
  grants and applied cleanly; `--expect-no-changes` then read 366 unchanged.
- **Cost:** one extra preview and apply (about 15 minutes) and a stop to ask the operator, with
  the pool half-built in between (overflow was still switched off).
- **Would have prevented it:** the runbook saying that a dependency added for preview correctness
  makes the first apply two-pass. It says so now (`docs/runbooks/ci-runner-reliability.md`,
  "Deploy and verify").
- **Also:** the passphrase label the secrets-layout runbook lists for Pulumi does not resolve yet;
  the current label does. A wrong guess costs one failed `op run`.

## Window 6 census, 2026-12-04

The admission read stopped when GitHub returned HTTP 502 on page 2 of the
30-job listing for run 45899486302, attempt 1, after all five retries.
A five-job page covering part of the same range succeeded. A resumable
job-page cache would let a retry reuse the completed historical reads.
