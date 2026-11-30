# Cache baseline review: social-mapper gains the party model's workspace dependencies

Date: 2026-11-30. Branch `@explore/social-mapper`, phase 1 of the party-centred redesign
(`apps/labs/social-mapper/research/party-redesign.md`).

## What changed

`@beep/social-mapper` adds `"@beep/epistemics"`, `"@beep/party-domain"`, `"@beep/shared-domain"`
and `"@beep/sqlite"` as `workspace:^` dependencies, `sharp` as a catalog dependency and
`@effect/sql-sqlite-node` as a catalog development dependency. `bun run beep tsconfig-sync` added
the matching project references to `tsconfig.json` and `tsconfig.check.json`.

## Finding

`bun run beep cache audit` reported five blocking findings, all `configuration-drift`:
`@beep/social-mapper#build`, `@beep/social-mapper#check`, `@beep/social-mapper#doctest`,
`@beep/social-mapper#lint:deprecated-apis` and `@beep/social-mapper#test`.

## Review

Every drifted task depends on the package's dependencies and gained the upstream edges to the four
new workspace packages. No command, cache flag, input, output, environment entry or pass-through
variable changed in the subject. The subject is recorded on the live `.bun-version` profile, under
the existing epoch and lint scope. The record grants no qualification and adds no exception row.

## Subjects

`@beep/social-mapper`.
