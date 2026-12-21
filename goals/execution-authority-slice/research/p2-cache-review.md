# Cache review for the ontology-domain property test edge (2026-12-21)

Reviewed on branch `execution-authority-slice` (PR #3780), on top of `38fb99e4a98`.
Reviewer: Claude Opus 5.5, lane `execution-authority-pr3780`.

The P2 decision-link change adds an optional `authorizedBy` IRI to `ChangeOperation`. Its
domain test decodes and encodes that schema, and the schema-first law (SFV4-arbitrary-tests)
requires schema-derived property coverage there. The property test draws its run count and
seed from `fcRuns` in `@beep/test-utils`, so `@beep/test-utils` joins the `devDependencies`
of one workspace:

- `packages/ontology/domain` (`@beep/ontology-domain`)

`bun run beep tsconfig-sync` then added the matching project reference to that workspace's
tsconfig files. On that head `bun run beep quality cache-policy` reports four blocking
findings and nothing else: `configuration-drift` on `@beep/ontology-domain#build`, `#check`,
`#lint:deprecated-apis` and `#test`.

## What changed

One input changed for all four tasks: the workspace's own `package.json` gained one
`devDependencies` line, which puts `@beep/test-utils` in the workspace's dependency closure.
Turbo derives a task's upstream edges from that closure, so each drifted task gains exactly one
upstream task. `bunx turbo run build check lint:deprecated-apis test
--filter=@beep/ontology-domain --dry-run=json` on this head:

| Task | Command | New upstream | Upstream tasks |
| --- | --- | --- | --- |
| `@beep/ontology-domain#build` | `bun run beep:build` | `@beep/test-utils#build` | 6 |
| `@beep/ontology-domain#check` | `beep-cli gate run check` | `@beep/test-utils#build` | 8 |
| `@beep/ontology-domain#lint:deprecated-apis` | `beep-cli lint deprecated-apis --package .` | `@beep/test-utils#transit` | 7 |
| `@beep/ontology-domain#test` | `bun run beep:test` | `@beep/test-utils#transit` | 8 |

## Why the drift is correct

The new edge is the invalidation the test needs. The workspace's `check` compiles
`test/Session.test.ts` and its `test` runs it; that file now imports `@beep/test-utils`. A
change to `@beep/test-utils` must re-key those tasks, or a cache hit could replay a passing
check or test over a changed run-count helper. `build` and `lint:deprecated-apis` follow the
same dependency closure by the root task definitions.

Nothing else moved. No `turbo.json` changed, so commands, cache flags, outputs, environment
keys and declared input globs are the ones already reviewed. Inputs only grow: one upstream
task per drifted task. The scope, profile and epoch of the baseline are unchanged, and no
qualification or exception row is added.
