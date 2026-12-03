# Host budget Vitest passthrough: cache review

Date: 2026-12-03. Lane: `host-budget-quality-widths`.

## What changed

Local quality runs now hand every Vitest task the host budget's worker count through
`VITEST_MAX_WORKERS`. Turbo runs in strict environment mode, so `turbo.json` adds
`VITEST_MAX_WORKERS` to `passThroughEnv` (never to `env`) on the Vitest tasks: `test`,
`test:property`, `doctest`, `test:integration`, `test:integration:parallel`,
`test:integration:serial` and `coverage`.

`bun run beep cache audit` then reports 346 blocking `configuration-drift` findings, all on
those tasks: 216 `#test`, 85 `#test:property` and 45 `#doctest`. The integration tasks,
`coverage` and `@beep/eyecite#test` run uncached, so the audit raises no finding for them, but
where a subject records their configuration the re-record carries the same `passThroughEnv`
list. The root `//` subject carries the `turbo.json` source drift.

## Review

The only configuration change on each drifting row is the one added `passThroughEnv` name.
A passthrough variable is available to the task but is not part of its hash: a dry run of
`@beep/types#test` keeps one hash with `VITEST_MAX_WORKERS` unset and set to `3`. Adding the
name changes each of these task hashes once, because Turbo hashes the declared passthrough
list; it never makes a hash depend on a host's worker count. Hosted CI exports no
`VITEST_MAX_WORKERS` and the CI quality profile sets none, so hosted test runs resolve their
worker counts exactly as before.

No command, output, cache flag or hashed environment changes. The root and every drifting
subject are re-recorded on the live `.bun-version` profile, `local-linux-x64-bun1.4.5`, under
the existing `qualification-v3` epoch and lint scope. The record grants no qualification.

## Subjects

The root `//` and the 217 packages that record a `#test`, `#test:property` or `#doctest` row.
