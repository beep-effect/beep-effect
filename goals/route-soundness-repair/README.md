# Route Soundness Repair

## Status

Lifecycle: `active`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Close the routing and proof soundness holes the ten-minute-certainty audit found, each with a mutation fixture or
replay, so later narrowing levers are admitted on a sound base: goal-data consumers on the code route, knowledge
policy on docs-only PRs, the `@beep/glob` setup closure, the bare-coverage self-judge, versioned final-check
receipts, Node 22 local coverage, base-ref CI patterns and one relevance model.

Source exploration: [`explorations/ten-minute-certainty`](../../explorations/ten-minute-certainty/README.md)
(MAP goal 2; provides `ci/route-soundness`, requires nothing).

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/route-soundness-repair/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Current Phase

P1 Implement — slice 1 (ROUT-03 census, `fix(ci): keep goal ops scripts, fixtures and research inputs on the
code route`) landed in #3064; slice 2 (COVE-02, bare coverage judges against its planned merge base) landed in #3115; slice 3 (YEET-08
slice 1, final-check receipts versioned by gate set) landed in #3177 and completes the first wave; P0 re-checked lever status at
`origin/main` 5e09d90a6da. Slice 4 (ROUT-03 slice 2) landed: per-package Turbo test inputs for every goal-data consumer and the ROUT-09 use-cases fixture row; slice 12 (PERIH-10) classifies pull requests against the base commit's CI patterns, and the four repo-wide test scans run as a Repo Sanity step.

Slice 5 (COVE-08) landed in #3794. The coverage job and its gate report now share the name
`Heavy / Coverage Regression`. Docs-only runs still skip the comparator. The CI reader
continues to recognize historical runs under the migration name.

Slice 6 (TEST-10) is in review in #3801. It makes the shared setup's glob dependency
explicit in unit tests, property tests and doctests. The regression test checks
reachability and exercises the task codec with schema-derived inputs.

Slice 8 (COVE-03) checks the exact Node version before local coverage and baseline writes. Cloud bootstrap
installs the coverage version alongside the default Node and prints the directory to prepend to `PATH`.
The slice's hosted coverage parity check is pending.

Slice 9 (COVE-04) adds typed diagnostics for coverage failures and missing-baseline warnings. The comparator
keeps its existing console output and exit status. Hosted Coverage Regression passed before the base merge.

Slice 10 (ROUT-07 slice 1) merged in #3678. Slice 14 uses one versioned RoutePlan registry for change-profile,
coverage path rules and lint-policy path escalation. Change-profile still reads the PR base's patterns. Coverage
still resolves workspace and fixture owners before selecting packages. Lint policy still handles deletion facts,
deprecation annotations and seal availability in its planner. The CI binary closure requires an operator hand
merge followed by a pin PR.

## Latest Evidence

- The [TEST-10 cache request](../../docs/reports/vitest-setup-cache-baseline-request-2026-12-21.json) records the previous digest of each reviewed subject.
- [TEST-10 setup dependency review](./research/test-10-cache-review.md) covers the three test families
  and 217 baseline subjects. Every cacheable task now reaches `@beep/glob#transit`. The original
  dry run already changed all their hashes on a glob edit, so the regression test also checks the graph.
- [ROUT-07 slice 1 differential](./research/rout-07-classifier-differential.md) replays 8,321 pull-request heads.
  The report gives the scope of the Test Plan partition projection and the evidence still needed for a narrowing change.
- Slice 14 replayed the same 8,321 heads after each adapter migration. All 65 admitted groups retained their
  verdict splits and witness sets.

- The root task fixture refuses coverage and baseline writes on an off-pin Node and preserves the existing
  coverage summary and baseline. CI producer fixtures cover refusal before writing artifacts, and the workflow
  drift test reads all three `check.yml` coverage pins and the overflow producer pin.
- `packages/tooling/tool/cli/test/yeet-final-check.test.ts`, `yeet-final-check-refresh.test.ts` and
  `yeet-ready-gate.test.ts`: a v1 receipt is refused on the head, through the ancestor refresh, across an unchanged
  rewrite and in `requireFinalCheck`; a v2 receipt under another gate set names the added and removed gates.
  `yeet-final-check-docs-drift.test.ts` fails on the pre-slice AGENTS.md ("Effect Diagnostics" is not a gate).
- `packages/tooling/tool/cli/test/goal-data-consumer-census.test.ts`: the generated census of consumed goal paths
  is red on the pre-slice patterns (548 consumed entries docs-only) and green after; change-profile gives
  `docs_only=false` for the frozen profile fixture, a citation ops `.py` probe, a `.ts` ops script and the ciops
  gate-order handoff JSON.

## Notes

- First slice, startable now: ROUT-03 slice 1, `fix(ci): keep goal ops scripts, fixtures and research inputs on
  the code route` (S, widening only). It has a deadline: if it cannot land by 2026-11-16, the #2999 docs-only
  widening is rolled back in full (exploration D8).
- First wave, all startable now: ROUT-03 slice 1, COVE-02 and YEET-08 slice 1 (three PRs, the packet limit).
- Every lever is open at graduation (checked against `origin/main` c90929b1ff1). #3008 made bare local coverage
  plan from the merge base without judging against it, so COVE-02 now applies to every bare run.
- Order: ROUT-03 first; TEST-10 re-records the cache-qualification baseline and
  reseals the policy fingerprint in its own PR; PERIH-10 waits for
  heavy-pool-diet's PERIH-11 pin bumps; ROUT-05 landed in certainty-scorecard, and the ROUT-07 differential must report before
  PERIH-04, YEET-02 or ROUT-01's residual land (#3030 landed its empty-leg skips first), or TURB-03 if a goal adopts
  it (D24). Every repair lands with a mutation fixture or replay.
- ROUT-02's host is the small docs-policy job D8 rules; the operator kept it on 2026-11-09 and the Repo Sanity
  hosting proposal is closed.
- Siblings that require `ci/route-soundness` before a narrowing lever lands: hosted-setup-tax and
  local-proof-under-ten. certainty-scorecard runs alongside and reports the runner-minutes these repairs add.
