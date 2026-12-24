# Host run pass-through cache review

This is the review basis for rewriting `standards/cache-baseline/_root.json`
after PR #3817. The reviewed tree is
`84713b9fb9ddb2dd7ef410106a20855f01966f71`, the `main` commit of that PR. The
baseline is written only by `beep cache baseline`, after an independent
reviewer approves this document, the request and the raw audit.

## What changed on main

PR #3817 added one name, `BEEP_HOST_RUN`, to `global.passThroughEnv` in
`turbo.json` and did not re-record the baseline. The local cheap-gates tier
owns `quality:cache-policy`, which has no corresponding hosted CI lane.
The blocking drift therefore fails the local cache-policy gate that
`beep yeet final-check` includes.

| Input | Reviewed SHA-256 | Current SHA-256 |
| --- | --- | --- |
| `turbo.json` source | `2dc0bd9b2f93517fca8b7f3b65ac362c77998e2cbc1165f7c93f3f293f0a8432` | `ae1c18b94b4545559ec355bed960b41e6ebb021b06be69f2fae20dfc783a8da5` |

The reviewed digest is the `turbo.json` of the parent commit
`48297e1b9fdeb`, and `git diff 48297e1b9fdeb 84713b9fb9d -- turbo.json` is that
single added line.

## Why pass-through is the right class

`BEEP_HOST_RUN` carries the path of a host-run registration so that a nested
quality command can join an eligible live parent group. Its only production
reader, `QualityHostRuns.service.ts`, also checks process ancestry as a
fallback. The registration affects host-slot admission and concurrency
scaling. No production reader uses it to determine a cached computation's
result. Declaring it in `global.passThroughEnv` preserves it across strict
Turbo task environments without keying cached results on a run-specific
registration path.

## Census comparison

`beep cache audit --json` with `TURBO_CONCURRENCY` unset reports two findings
and exits 1:

- blocking `global-configuration-drift` for `turbo-global-configuration`;
- non-blocking `configuration-source-drift` for `turbo.json`.

A separate `beep cache census --json` comparison against the recorded
baseline found the same 2,753 executable computations and no differences
in their commands, command digests, dependencies or configurations. This
includes all 59 root nodes, of which 22 have caching disabled. The audit
alone skips cache-disabled nodes. No package baseline needs a rewrite.

## Request

`docs/reports/host-run-pass-through-cache-baseline-request-2026-12-24.json`
covers only `//`. Its `previous` digest is the current file,
`86a591706096b917b9c0246fc03a0df626eeebae8650da03d08598387eaf7070`.

The scope `[@beep/identity#lint, @beep/types#lint]`, the profile
`local-linux-x64-bun1.4.5` and the epoch `qualification-v3` stay as they are.
The qualification ledger is not touched. This review grants no qualification,
exception, activation or runtime reuse.
