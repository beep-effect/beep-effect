# Hosted baseline implementation evidence (2026-12-21)

## Production path

`beep gate baseline <gate> --subject <subject> --job <job-partition>` resolves
`HEAD`'s merge base with `origin/main`, asks the existing `MainFeed` consumer for
that gate and exact subject, and imports the hosted report. Repeat `--job` for
multiple artifact suffixes. It creates no workflow or hosted run. If a completed
main run lacks that report, the lookup continues through the existing bounded
first-parent ancestor chain. Stored distances refer to the original merge base.

Automatic task scopes carry the merge base; label reads use SQLite only, under
the existing read deadline. The carrier head and `main` branch override cached
report metadata. Imported snapshots survive ordinary run and observation pruning;
the same-input baseline evidence is read under configured window W. Local runs
on main never fill the baseline. Run, observations, pruning and baseline snapshot
commit in the existing transaction with scheduler yield prevented. Version 3 is
an additive migration; the earlier tables and data remain intact.

## Real hosted evidence

The existing consumer resolved main run **50787753595**, attempt 1, at exact
merge base **ab0778517d219b040343c3972f40c028aaa5fc10**. The import read two
reports in **five REST requests**, no GraphQL. The imported data was `test` for
`@beep/repo-cli` (74 passed observations) and the `lane/lint` report (one passed
observation). SQLite reopened and decoded the snapshots with `origin=hosted`,
`branch=main`, and the selected hosted head.

An earlier read while that main run was incomplete resolved
**664f7c6febac486ec9f393fe07479efe9c53e3c4**, one commit before the merge base,
from run **50454707331**, attempt 1. Its test and lane reports were also green.
A bounded read of the ten most recent completed main Check push runs selected
failed run **49689884252** at **fec40f1c8e7c3ec3a640c1859a35c14f039345d5**;
the requested repo-sanity, lint-a and unit-e artifacts still held green reports.
That lookup used eight requests. No red item was invented or reported as real.

A later completed main push supplied a genuine red: run **50792222290**,
attempt 1, head **6fb189255c750b9fa12ec6441b367c5b921c1aa4**, artifact
`task-outcomes-50792222290-1-test-unit-shard-unit-d`. The existing consumer
fetched its `lane/test-unit` report in **three REST requests**. The uploaded
report contains **one failed item**. `importMainBaseline` persisted it under
that merge base, with `origin=hosted` and `branch=main`. A read-only lane
replay of that report, with a different run id, branch and input fingerprint,
returned **one `red-on-main` label** and **no missing-baseline notice**. The
failed item and outcome came from the hosted artifact; no failed item was
invented. The lane identity was a controlled replay, not a newly run gate.
No workflow, rerun or live gate execution was started for this evidence.

These receipts prove the live carrier, decoding, hosted import, ancestor path
and AC-H7 against an uploaded red report, alongside the deterministic fixtures.

## Deterministic verification

The shared memory/SQLite contracts cover red-on-main, local-main exclusion,
exact merge-base/gate/subject/item matching, ancestor distance, green baseline,
same-input retries, distinct inputs, diagnostic checked-unit absence, idempotence
and replay. A file-store test closes and reopens after ordinary pruning and
checks that its imported baseline still labels the item. CLI tests exercise the
existing archive decoder into history, mismatched index rejection, and fallback
past a run holding only another subject. Package and final-check results are
recorded below once they settle.

## P5 named-source review

Reviewed the named files with `git show` at the exact source revision
**1cf1ab943b930a27a8d660dce23f3d4cbb52f8ce**, after the orchestrator recovered
that object without moving the reference checkout's HEAD or working tree.

| Named source at the pin | Review result in this repository |
| --- | --- |
| `packages/sdk/src/utils/classify-test.ts:11-26` | The upstream latest-red/any-old-red rules are replaced by the packet's closed label priority, same-input flakiness and one-green recovery. The pure classifier remains the shared path. |
| `packages/engine/src/layers/HistoryTrackerLive.ts:13-41` | Its constant ten-run window becomes configured W, shared by reads and pruning. Branch isolation is explicit. |
| `packages/engine/src/services/HistoryTracker.ts:26` | Upstream keys file and full name; the model key also includes gate, subject and branch, with injective item fingerprints. |
| `packages/engine/src/utils/persist-transaction.ts:155-182` | Both implementations wrap the complete transaction in `References.PreventSchedulerYield`; the additive hosted snapshot uses the existing transaction and typed driver-error mapping. |
| `packages/engine/src/migrations/0003_run_retention.ts:1-63` | The pinned migration preserves history when pruning runs using `ON DELETE SET NULL`. This repository stores observations independently, so run pruning cannot cascade into its configured observation window. Corrected the packet's old 92-155 citation to the actual 28-64 retention span. |
| `packages/engine/src/layers/DataStoreLive.ts:217,458` and `DataReaderLive.ts:498` | Writes and pruning remain atomic; the read and retention window agree here. Only result data is ported. |
| `packages/engine/src/layers/DataReaderLive.ts:711-730` | The upstream query defines oscillation by timestamps. That differs from its classifier. Here baseline retries, lane labels, series and quarantine reconciliation share the same-input classifier. |
| `okf/limitations/concurrent-first-open-wal-switch.md:28-52` | Its untyped first-open WAL contention is replaced by typed bounded retries; the twelve-writer contract remains required. |
| `packages/engine/src/utils/resolve-project-key-from-cwd.ts:17-38`, `resolve-data-path.ts:69-113`, `okf/decisions/31-deterministic-xdg-path-resolution.md:117-125` | The repository keeps one file across clones and worktrees, uses XDG state through AppDirs, and canonicalizes origin rather than a workspace path or manifest name. |

The model and run package retain dual-copyright MIT licenses and their existing
README Attribution lists. No new upstream implementation was copied for P4.
No change broadens the sole driver edge beyond the separate dynamic SQLite
adapter. No GateRoot change is needed. P5's source review is complete; package results are recorded below.

## Census comparison

The packet's before receipt is `history/2026-11-20-census-before.md`: 0.133 log
digs per verification run and 1.211 turns per verdict, rules 2026-11-18.
The committed seven-day after report
`standards/agent-output-census/runs/2026-11-30T07-07-48Z--census-rules-2026-11-23.json`
covers 2026-11-23 through 2026-11-30 and records 0.108529 log digs per run and
1.172317 turns per verdict. The rules changed between receipts, and P4 had not
landed in that window, so these rows are evidence for the deployed lane-history
period, not a causal measurement of this hosted-baseline implementation.

## Verification receipts

- Shared memory/SQLite history suites: **54 tests passed**, including the
  twelve-writer 300-run contract, persisted baseline reopen after pruning,
  run-id self-exclusion and the actual ancestor-distance console assertion.
- `tsrs -p packages/tooling/library/repo-gate-run/tsconfig.test.json --noEmit`:
  **passed** after the schema, store and console changes.
- Reflection schema lint: **zero blocking and advisory findings**.
- Manifest research projection: **matches**; launcher **3,360 characters**;
  scoped whitespace check **passed**.

- `quality package-verify @beep/repo-gate-run`: **passed** lint (0.8 s),
  full audit (86.8 s), and docgen (14.3 s). The audit includes the complete
  package test suite and its corrected notice-preservation property.
- `quality package-verify @beep/repo-cli --quick`: **passed** lint (153.4 s)
  and source plus test typechecking (67.6 s), under the assigned worker proof
  scope. The failing/dying history test doubles implement the new import port.
- Focused console and driver-boundary suites: **32 tests passed**.
- Final focused carrier and CLI history rerun: **29 tests passed** (17.24 s).

The worker final check passed on the implementation commit `e940c00cc0`.
[PR #3785](https://github.com/beep-effect/beep-effect/pull/3785) carries
the hosted checks, including full CLI docgen, and the packet closeout.

## Review and hosted-check follow-up

The original counts above describe the implementation before review. The
follow-up exercises both import orders for one run seen at multiple distances.
Memory and SQLite retain the nearest coordinates. Failures with no matching
observation now carry a notice even if other items have a usable baseline.
In the mixed case the console reports both the gap and the ancestor distance.

- The four library suites passed all 62 tests. The full package proof passed
  lint, audit and docgen. The test TypeScript project passed separately.
- Nine additional CLI cases cover the entry point, feed lookup and failure
  boundaries. The two focused files passed 38 tests on Bun. Node passed
  36 and skipped two Bun-only cases.
- The focused Node V8 report covers all 46 lines, 51 statements, 16 branches
  and 11 functions in `GateBaseline.ts`. It also records the baseline command
  callback. These are local measurements for the affected code. The hosted
  comparison still evaluates the complete package.
- The corrected CLI fixtures passed package lint and type checking. The
  scoped lint and formatting checks passed on all 18 changed TypeScript files.
