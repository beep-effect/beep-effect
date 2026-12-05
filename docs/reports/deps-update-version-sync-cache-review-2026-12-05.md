# Cache review: `deps:update` runs version-sync (2026-12-05)

Subjects: `//` (`standards/cache-baseline/_root.json`) for the input change, and
every package subject for the inherited drift below.

## Input change

The root `package.json` script `deps:update` gains a final step,
`&& bun run beep version-sync --write`. Every root (`//`) task's `commandDigest`
covers the root scripts table, so all 59 root nodes move from
`29245355b9d189237ccf7870d597dac7a4fe217b6586bf075a3222673be02515` to
`794ee120e513665cd2ad16079d96042dccba16c112fb9ef4447de4b69dccb58e`.

`bun run beep cache audit` reports `configuration-drift` on these 37 cached root tasks:
`//#check:model-first-slices`, `//#config-sync:check`, `//#fallow:boundaries:advisory`,
`//#fallow:boundaries:config-check`, `//#fallow:dead-code:check`, `//#fallow:fix-preview:advisory`,
`//#fallow:flags:advisory`, `//#fallow:health:advisory`, `//#fallow:health:check`,
`//#fallow:security:advisory`, `//#goals:index-check`, `//#jsdoc:inventory:check`,
`//#jsdoc:ratchet:check`, `//#lint:allowlist`, `//#lint:circular`, `//#lint:deprecated-imports`,
`//#lint:ecosystem-polarity`, `//#lint:effect-imports`, `//#lint:effect-vitest`, `//#lint:holds`,
`//#lint:jsdoc:root`, `//#lint:judge-rubric`, `//#lint:native-runtime:roots`,
`//#lint:package-scripts`, `//#lint:package-test-typecheck`, `//#lint:policy-fingerprint`,
`//#lint:reflection-artifacts`, `//#lint:roadmap-refs`, `//#lint:schema-catalog`,
`//#lint:schema-first`, `//#lint:tsconfig-overlay`, `//#lint:tsgo-rules`,
`//#repo-sanity:changeset-graph`, `//#repo-sanity:sherif`, `//#repo-sanity:syncpack`,
`//#repo-sanity:versions`, `//#topo-sort`.

The same change re-records the root `turbo.json` source digest. `bun run beep lint
policy-fingerprint --write` adds the new
`packages/tooling/tool/cli/src/commands/VersionSync/internal/resolvers/EffectTsgoResolver.ts`
to the inputs of `@beep/repo-cli#lint:policy-fingerprint:version-sync`.

## Review

The census configuration of every root node (command, dependencies, cache flag,
inputs, outputs, env, passThroughEnv, dependsOn) is byte-identical to the
recorded baseline. Only `commandDigest` moved. No task gains a cache flag, output
or environment name. No qualification, exception row or scope change is
requested. Scope, profile and epoch are copied unchanged from `_root.json`.

## Inherited package drift

`bun run beep cache baseline` re-derives every subject, and refuses unless each
changed subject is reviewed. All 218 package subjects
(`standards/cache-baseline/@beep/*.json`) differ from their recorded text in one
way only: each cached Vitest-backed node gains the passThroughEnv name
`BEEP_VITEST_MAX_WORKERS_PLANNED`. That name entered `turbo.json` on `main` in
#3732 (`139f2bc0003`, "derive local quality widths from the fleet host budget"),
which re-recorded only the root subject. This change records it on the package
subjects. A pass-through environment name is not part of the Turbo hash, so no
cache key moves. No input, output, cache flag or dependency changes, and no
package configuration from this pull request is involved.
