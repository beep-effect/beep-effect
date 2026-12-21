# LINT-02 slice 8: changed-scope width evidence

Date: 2026-12-21. The goal remains active and the PR remains draft. The
controlled hosted latency and memory gate is unpaid. No savings are claimed.

## Baseline and prerequisites

The baseline is `429877dbf49b8b39d73add00b49dbaea7b5855f2`. Both prerequisites
are ancestors: knowledge-doctor placement (#3041, `e8c9a47971b`) and hosted
duplicate JSDoc removal (#3135, `86b3bdaccc`). P0 is complete in the manifest;
`2026-11-13-interim-lane-readings.md` records its interim baseline, which does
not qualify as this slice's controlled A/B.

The November 28 fixed-state-width decision names this slice as its reversal.
The later host-budget change (#3732, `139f2bc000`) changes total budgets but
retains the fixed one-slot state graph, so it does not supersede slice 8.

## Plan difference

Reserve two Turbo slots for medium, clamp the remaining state width to one
or two, and return unused slots to medium. Below three slots, run medium,
state and doctor in separate stages. The doctor retains its existing
placement outside the Turbo-slot count; the hosted gate must still measure
its CPU and memory contribution.

| policyLint | Baseline medium/state | Candidate medium/state | Candidate overlap |
| ---: | --- | --- | --- |
| 1 | 1 / 1 | 1 / 1 | Separate stages; baseline oversubscribed |
| 2 | 1 / 1 | 2 / 1 | Separate stages |
| 3 | 2 / 1 | 2 / 1 | Same stage |
| 4 | 3 / 1 | 2 / 2 | Same stage |
| 8 | 7 / 1 | 6 / 2 | Same stage |
| 16 | 15 / 1 | 14 / 2 | Same stage |

A one-slot budget cannot satisfy medium >=2. It stays bounded and is not
claimed to pass that acceptance condition. Profile and override domains are
unchanged.

The before/after plan comparison used the baseline source with only the
optional test-plan injection added to its test seam. Across all six widths,
serialized full-scope plans were byte-identical. Flattened changed-scope plans
were identical after stripping only `--concurrency=` arguments. Stage
grouping is the other intentional difference. Task sets, affected selection,
unfiltered state, proof base, doctor argv, timeouts and environment were
unchanged. This comparison executed no checker tasks.

Reproduce each candidate with `rootLintPolicyStagesForTesting` and an injected
`QualityConcurrencyPlan` for the widths above. The dedicated width test also
uses the real profile resolver for CI, current, workstation and a derived
one-CPU budget, including valid low overrides.

## Regression checks

The review regression reproduces on the original candidate with
`BEEP_QUALITY_CHECK_CONCURRENCY=2`: two scope tests incorrectly assume grouped
stages, and the state-width assertion computes zero. The corrected parallel
fixtures inject a four-slot plan; a separate test checks live grouping,
medium/state widths, proof base and doctor argv. Production scheduling is
unchanged by this correction.

From `packages/tooling/tool/cli`, run both suites with concurrency overrides
1, 2 and 3, then with the override unset, on Node and Bun:

```sh
BEEP_QUALITY_CHECK_CONCURRENCY=2 bunx vitest run test/quality-policy-width.test.ts test/lint-policy-scope.test.ts --maxWorkers=1
BEEP_QUALITY_CHECK_CONCURRENCY=2 bunx --bun vitest run test/quality-policy-width.test.ts test/lint-policy-scope.test.ts --maxWorkers=1
```

Both suites passed all 43 tests in each of the eight combinations: Node and
Bun, each with overrides one, two, three and unset.

The earlier failed-doctor regression passed at budgets two and four.
Package lint/typecheck uses
`bun run beep quality package-verify @beep/repo-cli --quick`. Scoped Biome,
Effect Vitest policy and comment-law checks cover the changed tests.

## Cache review

The source change adds no script, input/output, environment or hash contract.
`Tasks.ts` already appears in policy-tools fingerprints and declared root
task closures. Concurrency changes scheduling rather than checker results.
The cache audit reported zero blocking findings and 1,860 unassessed cached
computations; it does not establish qualification for every existing cache
entry. No cache baseline update is needed for this change.

## Remaining acceptance

No qualified controlled A/B evidence is recorded for this candidate. Existing
packet readings predate it and cannot establish its latency or memory effect.
Before merging, record at least ten qualified hosted runs per arm, with p50
and p95 each improving by at least 90 seconds and memory.peak below 24 GB.
Hosted gates deferred by the standard worker final-check also remain required.
Keep draft until those gates are met.
