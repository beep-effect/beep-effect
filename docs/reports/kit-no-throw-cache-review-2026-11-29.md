# Cache baseline review: the kit packages write no throw

Date: 2026-11-29. Lane: `kit-no-throw` (branch `refactor/kit-no-throw`).

## What changed

The lane creates `@beep/test-throw` (`packages/tooling/test-kit/test-throw`) with
`bun run beep create-package`, and adds it to the `devDependencies` of `@beep/schema` and
`@beep/utils`, whose tests now call `throwInTest`. `bun run beep tsconfig-sync` added the matching
project references.

## Finding

`bun run beep cache audit` reported 20 blocking findings:

- `configuration-drift` on the build, check, doctest, lint:deprecated-apis, test and test:property
  tasks of `@beep/schema` and `@beep/utils`: the tasks that depend on their package's dependencies
  gained a `@beep/test-throw#build` or `@beep/test-throw#transit` edge.
- `unreviewed-expansion` on the eight tasks of `@beep/test-throw`, a new subject.

## Review

Every drift is an edge to the one new dev dependency. No command, cache flag, input, output, environment entry
or pass-through variable changed in `@beep/schema` or `@beep/utils`. `@beep/test-throw` runs the
generated script block and per-package Turbo configuration of `bun run beep create-package`, with no
output, environment variable or pass-through beyond the generated shape.

The three subjects are recorded on the live `.bun-version` profile, under the existing epoch and lint
scope. The record grants no qualification and adds no exception row.

## Subjects

`@beep/schema`, `@beep/test-throw`, `@beep/utils`.
