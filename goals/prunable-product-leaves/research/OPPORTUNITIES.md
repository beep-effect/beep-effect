# Prunable product leaves: friction receipts

Receipts recorded while the work happened. Secrets, home paths and machine
identifiers are redacted.

## 2026-11-18: a goals doctor fixture passed locally only because the temp root had a stray `.git`

- **Doing:** seam 1b, the goals doctor test "skips a back-link into a pruned
  exploration, and reports an undeclared or kept one" (#3392).
- **Evidence:** hosted `Test Unit (repo-cli-3)` failed on two heads at
  `declared.exit.pipe(Exit.isSuccess, assertTrue)` while every local run
  passed, under Bun and Node and with the CI shard (`--shard=3/9`). The doctor
  failed with `NoSuchFileError` "Could not find repository root (looked for
  .git, bun.lock)": the exploration back-link check resolves the exploration
  from `findRepoRoot()`, and the fixture had no root marker. Locally the
  session temp root (`~/.cache/...`) held an empty `.git` directory left by
  some earlier run, so `findRepoRoot()` stopped there. The runner's `/tmp` has
  none. A fresh temp root without a marker reproduced the failure every time.
- **Would have prevented it:** temp-directory test fixtures that write the
  root marker a checkout has (here `bun.lock`) whenever the code under test
  locates the repository root. Running a doctor test with `TMPDIR` set to a
  fresh empty directory reproduces the hosted condition locally.

## 2026-12-21: the seam 1b reader inventory predates the cache policy move

- **Doing:** reconciling the second seam 1b change against current source.
- **Evidence:** the earlier surface note names `infra/r2-cache/policy-build-tools.txt`;
  `ci-runner-security.test.ts` now reads
  `packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt`, owned by
  `@beep/infra-turbo-cache`. The reader matrix must exercise workspace identity
  for this fixture, rather than incorrectly modeling it as a repository path.
- **Prevention:** reconcile every census path and subject against live source
  before implementing a delayed seam. Keep the workflow security assertions
  independent of the optional fixture assertion.

## 2026-12-21: the assigned lane resolves to the workstation compute profile

- **Doing:** preparing bounded validation requested for a worker lane.
- **Evidence:** `bun run beep compute profile` prints `workstation`; the parent
  authorized the supported invocation-local `BEEP_COMPUTE_PROFILE=worker`
  override for normal final-check, without manual skips or machine changes.
- **Prevention:** include the resolved compute profile in lane admission so the
  expected proof budget is explicit before execution.

## 2026-12-21: a pilot skip also aborted independent proofs

- **Doing:** independent review of the seam 1b test-reader change.
- **Evidence:** the pilot guard in `goals-bootstrap-plan.test.ts` ran before
  the 20 portfolio-index permutations and the minimal bootstrap compiler's
  zero-write proof. A declared-owned or declared-pruned pilot therefore
  skipped these independent checks on the first implementation head.
- **Prevention:** give every independent proof its own unconditional test.
  Keep the pilot snapshot/adoption assertions guarded, and exercise the
  independent proof helpers with both declarations in isolated fixtures.

## 2026-12-21: a directory assertion needs every surviving input in its guard

- **Doing:** the second independent review of seam 1b test readers.
- **Evidence:** the burst retirement assertion checks every directory entry,
  but the guard named only its two expected files. An owned packet with a
  kept third launcher could therefore skip the assertion that rejects it.
- **Prevention:** use one shared directory guard for burst and pilot snapshots.
  Include the directory, recursively discovered descendants, required inputs
  and literal kept paths, and test the actual guard with a kept third launcher,
  nested kept descendants, glob carve-outs and missing literal kept inputs.

## 2026-12-21: hosted review found an owned directory replaced by a file

- **Doing:** hosted review remediation on the same seam 1b branch.
- **Evidence:** an owned file at the burst-directory path passed `exists` but
  failed the guard's recursive directory read before the ownership skip.
- **Prevention:** inspect the existing path's type before enumeration. Preserve
  the required and literal kept paths in the decision even for a file or
  missing directory. Exercise owned and undeclared file replacements, mixed
  kept inputs and missing owned paths through the actual guard.

## 2026-12-21: scoped Fallow reproduced the hosted failure in test fixtures

- **Doing:** reproducing the Fallow Advisory Envelopes red against the branch
  base without a broad build or CI retry.
- **Evidence:** `quality fallow audit --check --base <merge-base>` identified
  two introduced complexity findings in the new checkout-guard generators
  (cognitive 10 and 14). Scoped health reported those same functions. T3's
  hosted log tail contained the audit task failure but clipped its diagnostic.
- **Prevention:** separate fixture workspace/content preparation and declaration
  encoding from the guard/assertion test flow. Keep the baseline unchanged and
  rerun the scoped audit and health after the actual refactor.
