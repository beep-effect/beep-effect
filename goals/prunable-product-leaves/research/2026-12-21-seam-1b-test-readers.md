# Seam 1b test readers: current-source reconciliation

This is the second seam 1b change after #3392. It adds guards to the remaining
five reader files using the inventory and declaration rule already on main.
It does not close the whole goal: seams 2 through 5 and the prune rehearsal
remain open, and this change still requires parent review and integration.

## Reader subjects

| Reader | Current input | Subject and scope |
| --- | --- | --- |
| `skills-relock.test.ts` | `renovate.json` | Repository path; only the Renovate manager test skips. |
| `ci-runner-security.test.ts` | `packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt` | Workspace `@beep/infra-turbo-cache`; the policy assertion is a separate test, leaving every other producer workflow assertion running. The earlier `infra/r2-cache` path is historical. |
| `ci-runner-security.test.ts` | `goals/speed-loop/ops/runner-burst/` | Packet `goals/speed-loop`; the retirement fixture checks both file paths before reading the directory. |
| `goals-bootstrap-plan.test.ts` | `goals/knowledge-surface-automation/ops/manifest.json` and packet snapshot | Packet `goals/knowledge-surface-automation`; five live pilot tests consult inventory before reading. Snapshot tests include the packet file names and literal kept paths in the guard, so a kept file anywhere in the snapshot remains strict. Synthetic compiler fixtures remain unconditional. |
| `goals-graph.test.ts` | Evergreen pilot capability registrations | Packet `goals/knowledge-surface-automation`; the pilot assertions run separately from the unconditional full census, reference evaluator parity and zero-write proof. |
| `goal-data-consumer-census.test.ts` | Exclusions for cache-adoption and stacked-PR packets | Resolve the exact exclusion reference through the shared subject rule, preserving file-level keep carve-outs. Owner-workspace pruning remains supported. |

The file-reader helper uses `isCheckoutPathPruned` before resolving each skip
subject, and skips a multi-file reader only if every input is pruned. This keeps path-level `keep` entries strict even inside an owned
packet or workspace. Every skip uses the existing named-subject note.
Undeclared absence reaches the original assertion or file read.

## Regression evidence

`checkout-skip.test.ts` exercises each fixture class through real temporary
files and the actual inventory loader. Each has six cases: absent declared,
absent undeclared, live owned replacement, live stale upstream content, live
owned with a kept file, and absent declared with a kept file. Strict cases
actually execute the file read and reject missing or replacement content.
The policy fixture includes workspace discovery and a package-name declaration.
Additional cases protect a missing product packet with a keep entry and a mixed burst reader with a kept input in either order.
The census suite adds the same six declaration cases for both pending
exclusion references. Existing owner and product-packet cases remain.

## Validation

All six focused suites passed, serially with one Vitest worker: checkout
skip contract 36, skills relock 21, runner security 71, bootstrap plan 33,
goals graph 20, and consumer census 73 (254 tests total after the review correction). The census uses
its dedicated `vitest.repo-scans.config.ts`; the package default intentionally
excludes these repository-scan suites. The five default-config suites also
passed together with file parallelism disabled before the review correction
(177 tests). After the correction below, bootstrap passed all 33 tests and
the census passed all 73 tests again; quick package verification also passed.

`bun run beep quality package-verify @beep/repo-cli --quick` passed lint and
check. Scoped `lint effect-vitest --files` found no introduced findings;
`goals manifest --check`, manifest JSON validation, launcher size and
`git diff --check` passed. The frozen dependency install completed without
a lockfile change. No other workspace package was edited.

The parent integration handoff carries the head-pinned receipt from normal
`BEEP_COMPUTE_PROFILE=worker bun run beep yeet final-check`, without manual
skips. Hosted-only gates deferred by that profile still require hosted proof;
local scoped checks alone do not claim whole-goal acceptance.

No real leaf was removed. No declaration is shipped in the full repository.
No workflow, Turbo configuration, cache baseline or policy fingerprint changes
are part of this change.

## Independent review correction

Review found that two pilot guards also aborted independent proofs. The index
parity suite now separates the pilot's retain-only manifest assertion from
all 20 `buildPortfolioIndexContent` directory permutations. The zero-write
suite separates pilot snapshot/adoption compilation from
`compileMaterializationPlan(minimalInput, [])`. Both independent tests run
without a pilot guard.

Two isolated regression fixtures declare the pilot pruned or owned. Each
records the pilot skip, then executes the same unconditional proof helpers:
all 20 portfolio-index permutations, nonempty minimal compiler output, and
byte-identical Git status around minimal compilation. Other fixture packets
populate the index, so the permutations exercise retained manifest reads.
The owned fixture retains replacement pilot content; the pruned fixture never
creates that packet. No real checkout or product leaf is changed.

Validation of the correction: bootstrap 33/33; census 73/73, run serially
with one worker; `package-verify @beep/repo-cli --quick` lint and check green;
scoped Effect/Vitest lint introduced zero findings. The updated committed
head receives a fresh normal worker final-check receipt before publication.
