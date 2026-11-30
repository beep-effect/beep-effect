# Cache baseline review: the kit packages write no throw

Date: 2026-11-29. Lane: `kit-no-throw` (branch `refactor/kit-no-throw`).

## What changed

The lane creates `@beep/test-throw` (`packages/tooling/test-kit/test-throw`) with
`bun run beep create-package`, and adds it to the `devDependencies` of `@beep/schema` and
`@beep/utils`, whose tests now call `throwInTest`. `bun run beep tsconfig-sync` added the matching
project references. `bun run beep lint policy-fingerprint --write` added
`packages/tooling/test-kit/test-throw/package.json` and `packages/foundation/modeling/identity/src/Defect.ts`
to the policy-fingerprint inputs in `turbo.json`.

## Finding

`bun run beep cache audit` reported 21 blocking findings and one review finding:

- `configuration-drift` on the build, check, doctest, lint:deprecated-apis, test and test:property
  tasks of `@beep/schema` and `@beep/utils`: the tasks that depend on their package's dependencies
  gained a `@beep/test-throw#build` or `@beep/test-throw#transit` edge.
- `unreviewed-expansion` on the eight tasks of `@beep/test-throw`, a new subject.
- `configuration-drift` on `//#lint:policy-fingerprint`, and `configuration-source-drift` on
  `turbo.json`: the two new input paths.

## Review

Every drift is an edge to the one new dev dependency or a new policy-fingerprint input path. No command, cache flag, input, output, environment entry
or pass-through variable changed in `@beep/schema` or `@beep/utils`. `@beep/test-throw` runs the
generated script block and per-package Turbo configuration of `bun run beep create-package`, with no
output, environment variable or pass-through beyond the generated shape.

The root and the three package subjects are recorded on the live `.bun-version` profile, under the existing epoch and lint
scope. The record grants no qualification and adds no exception row.

## Subjects

`//`, `@beep/schema`, `@beep/test-throw`, `@beep/utils`.
