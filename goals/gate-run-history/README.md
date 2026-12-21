# Gate Run History

## Status

Lifecycle: `completed-retained`

Source: [`ops/manifest.json`](./ops/manifest.json)

## Mission

Record every gate report by branch and label each failure against the lane's own runs and main's hosted results, with a fix-loop delta on every re-run.

## Launch

Use this command for execution-capable sessions:

```text
/goal follow the instructions in goals/gate-run-history/GOAL.md
```

`GOAL.md` is the compact launcher. `SPEC.md` remains the normative contract.

## Read This First

1. [`GOAL.md`](./GOAL.md) - compact `/goal` launcher.
2. [`SPEC.md`](./SPEC.md) - normative source of truth.
3. [`PLAN.md`](./PLAN.md) - active execution plan.
4. [`ops/manifest.json`](./ops/manifest.json) - machine-readable routing.
5. [`research/`](./research/) - supporting research, if present.
6. [`history/`](./history/) - evidence and closeouts, if present.

## Result

[PR #3785](https://github.com/beep-effect/beep-effect/pull/3785) connects gate history to hosted main reports.
The importer looks for the gate and subject at the merge base, then checks a bounded set of earlier commits.
The console reads the saved result locally and identifies failures already present on main.

## Latest Evidence

The [hosted baseline evidence and port review](history/2026-12-21-hosted-baseline.md) record
both exact and ancestor imports. Run 50792222290 supplied a failing item that a read-only replay
labelled `red-on-main`. The library audit, docgen, CLI type checks and focused tests passed.
The [reflection](history/reflections/2026-12-21-codex.md) covers the design and its limits.

## Notes

Graduated 2026-11-18 from `explorations/agent-verification-output` (MAP candidate 4). Read that
packet's `BRIEF.md` ("History"), `DECISIONS.md` (`history-baseline`) and
`research/vitest-agent-core.md` sections 3.2 to 3.4 and 9 before P0, then
`goals/gate-report-core/SPEC.md`, whose model and console slots this goal fills. Provenance and
licenses are in [`research/SOURCES.md`](./research/SOURCES.md); the decisions this goal carries
are under [`decisions/`](./decisions/).

## Import a hosted baseline

```sh
bun run beep gate baseline test --subject @beep/repo-cli --job verify-repo-sanity
```

Use the exact gate and subject recorded by the package or workspace report.
Repeat `--job` for multiple artifact job-partition suffixes; grouped suffixes
such as `test-unit-shard-repo-cli-1+repo-cli-6` are accepted. A missing report
continues through the bounded ancestor lookup. Import again after the lane's
merge base changes. The gate's render path performs no network lookup.
