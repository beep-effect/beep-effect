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
| `ci-runner-security.test.ts` | `goals/speed-loop/ops/runner-burst/` | Packet `goals/speed-loop`; the retirement fixture uses the shared directory guard over all descendants, required inputs and literal keep carve-outs. |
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
skip contract 51, skills relock 21, runner security 71, bootstrap plan 33,
goals graph 20, and consumer census 73 (269 tests total after the review corrections). The census uses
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

## Directory-wide retirement assertion correction

A second review found that the burst guard named only its two expected files,
although the retirement assertion rejects every unexpected directory entry.
The reader now uses `skipWhenCheckoutDirectoryPruned`, shared with the pilot
snapshot guard. It checks the directory itself, every recursively discovered
entry, required files and literal kept paths before deciding whether to skip.
A live kept third launcher, nested kept entry or glob-kept file therefore
keeps the directory assertion strict. A literal kept input remains strict
when missing as well. Wholly declared-pruned and wholly owned inputs still
skip with their named packet; undeclared absence reaches the failing read.

Nine isolated filesystem fixtures exercise that actual shared guard, rather
than a parallel model of the guard. They cover declared and undeclared
absence, an owned replacement with an unkept third entry, an ordinary live
upstream directory, a kept expected README, a kept third launcher, a nested
kept launcher, a missing literal kept README, and a glob-kept third launcher.
Strict fixtures execute the retirement directory/file assertions and either
pass or fail as appropriate. The reviewer counterexample reaches and fails
the unexpected-entry assertion.

The analogous-reader sweep found the pilot snapshot enumeration and moved it
to the same shared helper. The graph provider and manifest counterfactual
read only the pilot manifest. The Renovate manager and producer policy are
file comparisons; their other workflow/census checks remain unconditional.
Census exclusions classify source references and do not assert the contents
of their referenced directories. Those readers keep their exact-path guards.

Validation of the directory correction: checkout guard 45/45, runner security
71/71 and bootstrap 33/33 passed together, serially with one worker and file
parallelism disabled (149 tests). The consumer census then passed 73/73 using
its dedicated configuration. Quick repo-cli package lint/check and scoped
Effect/Vitest lint passed; zero new detector findings. Unaffected skills and
graph proofs retain their preceding results. A fresh normal worker receipt
is required for the committed correction before its single branch update.

## Hosted review: owned directory replaced by a file

The directory guard now checks the existing path's type before attempting
recursive enumeration. A file replacing an owned directory can therefore
skip without a `readDirectory` error. Directory, required and literal kept
paths remain inputs to the skip decision even when the directory is missing
or replaced by a file. A kept required input or descendant still prevents the
skip and reaches the original failing reader.

Six additional actual-guard fixtures cover owned and undeclared file
replacements, an owned file with a kept required README or kept third launcher,
a missing owned directory, and a missing owned directory with a kept README.
The earlier kept-third-entry, nested, glob and independent-proof controls remain.

Scoped Fallow audit against the merge base reproduced two introduced
complexity findings in the new checkout-guard test generators (cognitive 10
and 14); health identified the same functions. Fixture workspace preparation,
burst content preparation and declaration encoding are now separate helpers,
leaving the guard/assertion flow direct. No suppression, threshold or baseline
was changed. The corrected scoped audit reports zero findings. The hosted
log tail identifies the audit task failure but clips the original diagnostic;
the attribution here comes from the local diff-aware reproduction.

Validation after the hosted-review correction: checkout guard 51/51, runner
security 71/71 and bootstrap 33/33 passed together, serially with one worker
and file parallelism disabled (155 tests). Census then passed 73/73. Quick
repo-cli lint/check and scoped Effect/Vitest lint passed. Corrected diff-aware
Fallow audit and health both returned exit status 0 with zero findings against
merge base `429877dbf49b`. The raw runs retain workspace-configuration warnings
about hidden source and entry globs; those configuration and dependency inputs
are unchanged from that base. No baseline or suppression was added.
