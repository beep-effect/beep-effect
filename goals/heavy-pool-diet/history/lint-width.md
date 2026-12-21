# LINT-02 slice 8: changed-scope width handoff

Date: 2026-12-21. Goal remains active. Keep the candidate PR draft: the hosted
latency and memory admission gate has not been paid. No savings are claimed.

## Grounding and ownership

The assigned lane started clean at `origin/main`
`429877dbf49b8b39d73add00b49dbaea7b5855f2`, with no merge/rebase in progress,
no registered competing session, and zero unacknowledged checkout inbox rows.
No other checkout was edited or installed. Graft is retired according to
`docs/runbooks/cloud-environments.md`; neither its command nor server exists
here, so discovery used source search.

P0 is complete in the manifest. Its interim baseline is recorded in
`2026-11-13-interim-lane-readings.md`; those readings do not qualify as this
slice's controlled A/B. The prerequisites are ancestors of this base:
knowledge-doctor placement (#3041, `e8c9a47971b`) and hosted duplicate JSDoc
removal (#3135, `86b3bdaccc`). The November 27 checkpoint already records slice
6 landed, superseding the older open-slice prose.

The November 28 fixed-state-width decision explicitly names this slice as its
reversal. The later host-budget change (#3732, `139f2bc000`) changes the total
budget but leaves that split intact. Slice 8 is therefore still applicable.

Only the changed-scope plan, its deterministic test seam, dedicated width and
scope tests, and this packet's evidence/decisions change. The gate-report
execution/recorder surfaces and model-first implementation are untouched;
`check:model-first-slices` stays in the task set. No scheduler, monitor,
workflow, lockfile, root Turbo, shared Vitest configuration or coverage floor
changes are included.

## Reproducible plan difference

The state ceiling is two. Reserve two slots for medium, clamp the remainder
to one or two for state, and give unused slots back to medium. At budgets
below three, serialize medium, state and doctor. `policyLint` retains its
existing meaning as a Turbo-task budget; the doctor is outside that count.
The hosted gate must still measure the doctor and its archive children.

| policyLint | Baseline medium/state | Candidate medium/state | Candidate overlap |
| ---: | --- | --- | --- |
| 1 | 1 / 1 | 1 / 1 | Separate stages; baseline oversubscribed |
| 2 | 1 / 1 | 2 / 1 | Separate stages |
| 3 | 2 / 1 | 2 / 1 | Same stage |
| 4 | 3 / 1 | 2 / 2 | Same stage |
| 8 | 7 / 1 | 6 / 2 | Same stage |
| 16 | 15 / 1 | 14 / 2 | Same stage |

Budget one cannot satisfy medium >=2. It remains bounded and is explicitly
not claimed to pass that acceptance condition. No hardware-profile or override
domain was raised to hide this contradiction.

The comparison used the base `Tasks.ts` from `git show`, adding only the
candidate's optional test-plan injection to the baseline test seam. Across
all six widths, serialized full-scope plans were byte-identical. Flattened
changed-scope plans were identical after removing only `--concurrency=` argv:
tasks, ordering, affected selection, unfiltered state, proof base, doctor argv,
timeouts and environment were unchanged. Low-budget stage grouping is the
other intentional difference. No task was executed by this comparison.

Reproduce the candidate through the exported
`rootLintPolicyStagesForTesting("/repo", { base: "review-base", hosted: true, plan })`
with `QualityConcurrencyPlan.make` for each width above. The dedicated test
constructs plans through the real profile resolver for CI, current,
workstation and a derived one-CPU budget, including valid low overrides.
The lane retains the exact comparison script and complete plans in
`.beep/lint-width/compare.ts` and `plan-before-after.json`; the durable private
handoff copies both for reuse from this checkout root.

## Validation

Run test commands from `packages/tooling/tool/cli`:

```sh
bunx vitest run test/quality-policy-width.test.ts test/lint-policy-scope.test.ts --maxWorkers=1
bunx --bun vitest run test/quality-policy-width.test.ts --maxWorkers=1
BEEP_QUALITY_CHECK_CONCURRENCY=2 bunx vitest run test/quality-tasks.test.ts -t 'fails fast on local cheap reds, collects hosted reds, and refuses stale inventory comparisons' --maxWorkers=1
BEEP_QUALITY_CHECK_CONCURRENCY=4 bunx vitest run test/quality-tasks.test.ts -t 'fails fast on local cheap reds, collects hosted reds, and refuses stale inventory comparisons' --maxWorkers=1
```

Results: Node scope/width suites 42/42; Bun width suite 25/25; existing
failure-propagation test passed once at each budget, including failed doctor.
The first scope run correctly failed the two old fixed-width assertions;
three width assertions in that dedicated scope file were updated. The first
package proof found formatting and a new test's missed pipeable opportunity;
both were fixed. The subsequent
`bun run beep quality package-verify @beep/repo-cli --quick` passed lint/check.
No full audit was run on this constrained worker.

Root checks: focused Biome passes; scoped Effect Vitest policy, cache audit,
packet manifest regeneration and diff whitespace are recorded in the private
handoff. The cache audit reports zero blocking findings and 1,860 unassessed
computations. It does not qualify every existing cache entry.

## Hashing and cache review

No scripts, task inputs/outputs, manifests, environment contract, task set or
hash implementation changes. Turbo concurrency affects scheduling rather
than checker results. `Tasks.ts` already appears in policy-tools fingerprints
and declared root task closures, so ordinary source edits re-key those
consumers. The cache audit found no configuration drift requiring a reviewed
baseline update. No fingerprint, cache baseline or root Turbo rewrite is
needed for this scheduling-only change.

## Remaining acceptance and publication

Qualified candidate hosted observations: zero. Qualified controlled arm
pairs: zero. Existing packet readings predate this candidate and cannot
establish its latency or memory effect. Obtain at least ten runs per arm,
p50 and p95 each at least 90 seconds better, and memory.peak below 24 GB
before any merge decision. No seeded-failure or manufactured A/B runs were
created. The parent owns hosted review, any further publication step, merge
and retirement; this lane never monitors or merges.

The initial Git identity check failed before committing. The parent authorized
command-scoped use of the repository owner's existing public noreply identity
after verifying two specified commits match. No persistent identity, signing
or credential configuration was changed, and no hook was bypassed. Worker
final-check must be run on the resulting committed head; the earlier dry-run
and dirty-tree refusal provide no committed-head proof. Exact final SHA,
receipt and publication state are in the durable private handoff.

Nothing needs Benjamin.
