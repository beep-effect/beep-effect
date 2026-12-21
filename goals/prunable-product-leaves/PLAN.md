# Prunable product leaves Plan

## Status

Status: `in-progress` (seam 1 done in #3379; seam 1b in progress, then seam 2)

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | done | Inspect source hierarchy and confirm scope. | Required facts and blockers are recorded. |
| P1 Implement | in-progress | Make the smallest changes that satisfy `SPEC.md`. | Acceptance criteria are met. |
| P2 Verify | pending | Run required checks and capture evidence. | Verification is green or blockers are documented. |
| P3 Yeet: PR to mergeable | pending | Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved. | `mergeStateStatus` is `CLEAN`; zero unresolved review threads. |
| P4 Close | pending | Write the closeout reflection and flip packet state. | Packet status and evidence are updated; a closeout reflection exists. |

## Seams

P1 Implement and P3 Yeet run once per seam; a seam is a PR. Payoff order: each
seam removes the largest remaining class of edits a pruned checkout would need,
starting with the one that touches only tests and laws. At most three of this
packet's PRs are open at once.

| Seam | Status | First step | Done when |
| --- | --- | --- | --- |
| 1, tooling fixtures tolerate absent product paths | done: #3379; surfaces and the pruned run in [`research/2026-11-17-seam-1-surfaces.md`](research/2026-11-17-seam-1-surfaces.md) | Search for an existing repo-path presence helper; design the subject schema; then the census, shard-plan, `PrivateHomePaths`, `runner-burst` and ontology surfaces, plus the `packages/tooling/**` sweep. | Each surface skips and reports an absent subject, keeps a present one strict, and has both tests; `package-verify` passes for `@beep/repo-cli` and `@beep/ontology`. |
| 1b, a checkout declares its own prunes | in-progress: the rule, the inventory and the source surfaces in the first of two PRs ([`decisions/2026-11-18-seam-1b-two-prs.md`](decisions/2026-11-18-seam-1b-two-prs.md)); surfaces in [`research/2026-11-18-seam-1b-surfaces.md`](research/2026-11-18-seam-1b-surfaces.md) | Write the `CheckoutPruneDeclaration` schema (entries `{ path, why, packageName? }`), the `RepositoryPathSubject` variant of `CheckoutSubject`, and the `@beep/repo-cli-kit/CheckoutPrune` reader for `checkout-prune.jsonc` in `standards/` (a file this repository does not ship) ([`decisions/2026-11-18-checkout-prune-declaration.md`](decisions/2026-11-18-checkout-prune-declaration.md)), then have `loadCheckoutInventory` read it. | A subject skips when its directory is gone, it is in `productLeaves` or declared pruned, and no keep entry covers it. An owned entry skips the checks of a path the checkout replaced. Absent and undeclared fails, and a prune entry that matches a live path outside every keep entry is a finding. Each surface class has these tests: absent and declared skips, absent and undeclared fails, a live owned subject skips while the same path without an owned entry stays strict, a keep carve-out stays strict, and a missing product leaf under a keep entry fails. The surfaces #3379 left tolerate a declared prune too: `skills-relock.test.ts` (root `renovate.json`), `ci-runner-security.test.ts` (`infra/r2-cache/policy-build-tools.txt`, `goals/speed-loop`), `goals-bootstrap-plan.test.ts` and the `goals-graph.test.ts` census (`goals/knowledge-surface-automation`), and the census exclusions for `goals/turborepo-quality-cache-adoption` and `explorations/stacked-pr-adoption`. So do links to declared-pruned targets in `goals doctor`, `knowledge doctor` and `lint:roadmap-refs` (skipped and counted), and `.fallowrc.jsonc` entries whose targets are declared pruned. No workflow, shard plan or lane data changes. Split into 1b and 1c if one PR is too large to review. |
| 2, legal CLI command groups become their own package | pending | Map the command-group registry (`commands/Root.ts`, `internal/dispatch/Dispatch.manifest.ts`) and how a package registers commands into the CLI. | `@beep/repo-cli` has no product-leaf manifest edge; the import-boundary rule is green with the seam 3 and 4 rows allowlisted. |
| 3, party is provider-neutral | pending | Design the party-owned contact-evidence schema `ContactEvidence.model.ts` reads instead of `GraphContact`. | `@beep/party-server` and `@beep/scratchpad` have no product-leaf edge; the seam 3 allowlist rows are deleted. |
| 4, generated aggregation, re-homed proof, agents thread model | pending | Design the db-admin generator over present slices (the tsconfig-sync pattern), and the doctrine text. | db-admin's barrel, registry and manifest edges are generated from the present slices; the leaf migration modules (`src/migrations/<Leaf>*.ts`) and their `test/**` and `test/integration/**` files live in the owning slices' `tables` packages; the `drizzle/` SQL and migration-module placement decisions are recorded and the generator leaves no SQL for a removed leaf; the accepted-proof manifest leaves repo-cli; agents has no `workspace` edge; the allowlist is empty; the doctrine amendment and `DECISIONS.md` entry are merged. |
| 5, CI tables follow the present workspaces | pending | List every CI table in repo-cli source that names a package and every proof that reads it against the live workspace ([`decisions/2026-11-17-ci-tables-seam.md`](decisions/2026-11-17-ci-tables-seam.md)). | The lane partition table, the Desktop steps, the sharded partition sources and the check-census targets derive from or are filtered by the present workspaces; the rehearsal's ci-lane and ci-docs-policy tests pass while the full checkout keeps every guard. |

P2 Verify runs the prune rehearsal (`SPEC.md` "Definitions") after seam 5 and
records the transcript under `history/`. Facts per seam:
[`research/2026-11-17-product-leaf-couplings.md`](research/2026-11-17-product-leaf-couplings.md).

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the `/reflect` skill to
   `history/reflections/<YYYY-MM-DD>-<agent>.md`. Its YAML frontmatter must
   validate against `ReflectionFrontmatter`.
2. Run `bun run beep lint reflection-artifacts`.
3. Update `README.md` (status, latest evidence) and `ops/manifest.json` phase
   statuses. Once the final PR is open, run
   `bun run beep goals set-status prunable-product-leaves completed-retained`: it writes
   `closeout` naming that PR with the matching `initiative.status`, and the
   commit ships in the final PR. After the merge,
   `bun run beep goals completion refresh --slug prunable-product-leaves` must print verified;
   name any red required check in a committed decision file
   (`redAttribution`).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep `SPEC.md` normative and update it only when the contract changes.
- Keep this plan current; archive old run outputs under `history/`.
- Status checkpoints are `kind: checkpoint` files under `decisions/`
  (`bun run beep goals decisions add prunable-product-leaves --kind checkpoint ...`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

```sh
test "$(wc -m < goals/prunable-product-leaves/GOAL.md)" -le 4000
jq . goals/prunable-product-leaves/ops/manifest.json
rg -n "prunable-product-leaves|GOAL.md|agentLaunchers|packetAnchorDocument" goals/prunable-product-leaves
git diff --check -- goals/prunable-product-leaves
```

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug prunable-product-leaves`; add a `kind: checkpoint` file there, never edit this block._

### Seam 1 done: repository fixtures skip a pruned packet or workspace, 2026-11-17

@beep/repo-cli-kit/CheckoutSubject holds the rule; eleven surfaces in repo-cli and @beep/ontology use it, and @beep/repo-cli-kit/ProductLeaves declares what may be pruned (research/2026-11-17-seam-1-surfaces.md). In the full checkout none of their tests skips. In a run with the product leaves and their packets pruned, every surface that names one skipped with its note, and each remaining repo-cli failure is attributed to seam 2, seam 4, the new seam 5 (CI tables), a rehearsal regeneration step, or the run itself. Next: seam 2.

Lane feat/prunable-seam-1 · PR #3379

Reverse: Revert the seam 1 PR; the surfaces assert unconditionally again.

### Directory guards preserve kept unexpected burst entries, 2026-12-21

Fixed the second P2 review finding: a shared directory guard includes the directory, every discovered descendant, required inputs and literal kept paths. Burst retirement and pilot snapshots both use it. Nine isolated tests exercise the actual guard, including the kept third launcher, nested and glob-kept descendants, missing literal kept input, valid owned replacement, declared absence and undeclared absence. Checkout 45/45, runner security 71/71 and bootstrap 33/33 passed serially together (149); census 73/73 and quick repo-cli lint/check passed. Public evidence: research/2026-12-21-seam-1b-test-readers.md. Parent owns fresh review and integration; later seams remain open.

Lane feat/prunable-seam-1b-test-readers-20261221

Reverse: Restore the file-only burst guard, reintroducing the reviewed kept-third-entry blind spot.

### Independent bootstrap and index proofs survive a pruned pilot, 2026-12-21

Fixed the P2 review finding on the first test-reader head: the 20 portfolio-index permutations and minimal bootstrap compiler zero-write proof now run as unconditional tests. Only pilot snapshot and adoption assertions retain the pilot guard. Isolated declared-pruned and declared-owned fixtures record that pilot skip and still execute both independent proof helpers. Bootstrap 33/33, census 73/73 and repo-cli quick package verification passed. Public evidence: research/2026-12-21-seam-1b-test-readers.md. Parent owns fresh review and integration; later seams and final rehearsal remain open.

Lane feat/prunable-seam-1b-test-readers-20261221

Reverse: Recombine the tests, restoring the reviewed risk that a pilot skip aborts independent proofs.

### Owned non-directory fixtures skip without hiding kept failures, 2026-12-21

The shared directory guard checks stat type before recursive reads. Owned file replacements and missing owned directories skip, while kept required or descendant inputs and undeclared paths remain strict. Six new actual-guard cases preserve prior mixed, nested, glob and independent-proof controls. Scoped Fallow audit and health reproduced two introduced test-generator complexity findings; workspace/content setup and declaration encoding were separated without baseline edits. Both corrected reports have zero findings. Affected tests passed 155/155 plus census 73/73; quick repo-cli lint/check and scoped Effect/Vitest lint passed. Draft #3797 remains on its published head while this correction is held locally for coordinated integration. Later seams remain open.

Lane feat/prunable-seam-1b-test-readers-20261221

Reverse: Restore exists-only enumeration and the combined fixture generators, reintroducing the reviewed owned-file error and introduced Fallow complexity.

### Seam 1b test readers reconciled with current source, 2026-12-21

The remaining five test-reader files now consult the declaration-aware checkout inventory at their relevant file reads. Repository paths, packet paths, and the relocated @beep/infra-turbo-cache policy fixture retain their actual subjects. The graph census and workflow security assertions remain independent of optional upstream fixture checks. Seam 1b implementation is submitted for parent review after #3392; validation evidence is recorded in research/2026-12-21-seam-1b-test-readers.md. Seam 1b is not claimed merged here. Seams 2 through 5 and the final prune rehearsal remain open.

Lane t3/seam-1b-test-reader-subjects

Reverse: Revert this reader change; the declaration model and earlier source surfaces remain available.

<!-- beep:decisions:end -->
