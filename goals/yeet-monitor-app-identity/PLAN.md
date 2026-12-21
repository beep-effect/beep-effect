# Yeet Monitor App Identity Plan

## Status

Status: `active`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | in-progress | Inspect source hierarchy and confirm scope. | Required facts and blockers are recorded. |
| P1 Implement | in-progress | Make the smallest changes that satisfy `SPEC.md`. | Acceptance criteria are met. |
| P2 Verify | pending | Run required checks and capture evidence. | Verification is green or blockers are documented. |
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
   `bun run beep goals set-status yeet-monitor-app-identity completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug yeet-monitor-app-identity` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- First slice (3a): port the monitor's five flake classes into the
  `beep ci rerun-runner-loss` classifier with per-class tests, widen the
  workflow triggers, then delete `rerunJob` from `MonitorLoop.ts` in the same
  PR so no window exists where neither side reruns.
- 3a starts after `github-budget-ledger` lands and can open while
  `github-state-worker` is in flight; keep the three-open-PR cap across the
  three packets. 3a does not touch the snapshot readers, but it shares
  `MonitorLoop.ts` with goal 2 (goal 2 stops the monitor's polling and
  migrates its reads, including the job-log GETs the fingerprints use; 3a
  deletes `rerunJob` and moves `YeetMonitorFlakeClass` to
  `src/internal/github/FlakeClass.ts`). Whichever PR lands second merges
  `main` first.
- 3b starts only after `github-state-worker` and 3a merge: swap the worker's
  credential source to the App via `LoadCredential=`, add the App installation
  to the ledger's configured identities, and land the ruling-reversal
  decision. `user` stays an explicit per-host configuration value, not an
  automatic fallback.
- Before/after evidence comes from the `github-budget-ledger` ledger: capture
  a 24 h user-identity baseline before the switch and a comparable window
  after it, and record both in `history/`.
- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add yeet-monitor-app-identity --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/yeet-monitor-app-identity/GOAL.md)" -le 4000
jq . goals/yeet-monitor-app-identity/ops/manifest.json
rg -n "yeet-monitor-app-identity|GOAL.md|agentLaunchers|packetAnchorDocument" goals/yeet-monitor-app-identity
git diff --check -- goals/yeet-monitor-app-identity
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug yeet-monitor-app-identity`; add a `kind: checkpoint` file there, never edit this block._

### Independent review repair held locally for parent acceptance, 2026-12-21

The repair is local to the original PR checkout and not pushed. Remote PR
#3791 remains at reviewed head `ce0770bdc6`; the provenance footer is untouched.
The six original review regressions were reproduced before changes. A later
local copy-evidence ordering regression and two false ownership scenarios were
also reproduced before their fixes. Ready/settle caller failures reported by
the parent were reproduced and are covered by actual loop contracts rather
than a restored monitor writer.

Proposed behavior and remaining cutover conditions are recorded in the review
wave decision and `monitor-handoff.md`. In particular, competing first failures
are explicit manual attention, not a spent retry, and terminal-conclusion
parity remains open. No full historical parity or hosted reachability claim
is made. No reduced-scope waiver or credential/3b change is adopted.

The final scoped Bun run passes 236 tests across classifier, monitor,
wave, status-chain, settle and monitor-ready suites; the same 236 pass under
Node with V8 coverage. Latest package-verify --quick passes lint (61.4s) and
check (54.9s). Scoped Effect test policy has introduced=0; the
package law check has no blocking findings and its 93 advisory findings are
in unchanged source files. Schema-tag-idioms reports zero findings. Only
`standards/schema-catalog/@beep/repo-cli.generated.jsonc` was stale and the
canonical package-scoped generator now verifies it current. The durable
result records the matching Node coverage run, final totals and standard
worker final-check on the final local commit. Three further setup/step-outcome
regressions were reproduced before the final fixes. Parent acceptance is required
before pushing this wave; all original merge holds remain.

Reverse: Reopen this checkpoint and rerun the source-attributed regressions and standard gates

### Phase 3a implementation and evidence gates, 2026-12-21

Phase 3a is implemented in the assigned feature lane from main
`429877dbf49b8b39d73add00b49dbaea7b5855f2`. No phase 3b, worker,
credential, sibling packet, check.yml or turbo.json change is included.
The goal remains active. Parent owns review, publication gaps, merge and
retirement; this lane does not watch or merge.

P0 separates source eligibility from observed run visibility. Its exact
historical retry enumeration and full parity acceptance remain open, as do
natural hosted monitor-class rerun and GITHUB_TOKEN completion-chain evidence.
No live rerun or seeded failure was executed. The proposed eight PR workflow
names and three safe push names are bounded in code and workflow tests;
uncovered workflow/events explicitly require manual attention.

Initial scoped Bun and Node coverage proofs each passed 102 tests across
ci-rerun-runner-loss, yeet-monitor-loop, yeet-wave-rerun and yeet-status-chain.
New final boundary/security checks and the package check are being verified
before the commit. Comment law against the base reports introduced=0 and
findings=0. The durable result and handoff record the final head, final test
counts and the standard worker final-check result without skipped gates.

Final scoped runtime proof: 111 tests passed on Bun and the same 111 passed
on Node with V8 coverage, across the four named suites. The full collector,
planner, and reporter cycle matches all five classes and proves no rerun
write through the monitor's client transport. Additional tests prove current-
head/attempt races, fresh ids and copied evidence across attempts, same-head
second-run suppression, hard-cap overrides, failed-only log reads, withheld
oversized/unreadable logs, incomplete inventories, mixed code-failure refusal,
one-time normalization, and neutralized workflow-command metadata. The last
Effect test-policy scan covers three edited test files with introduced=0.
Package-verify --quick passes lint and check; the final run is recorded in
the durable result. Whitespace, packet JSON, launcher size and monitor POST
removal checks pass. No test result is substituted for hosted evidence.

Reverse: Reopen the implementation checkpoint and rerun scoped proofs

<!-- beep:decisions:end -->
