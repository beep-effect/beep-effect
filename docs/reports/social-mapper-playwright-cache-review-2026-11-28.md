# social-mapper and playwright cache input review

Date: 2026-11-28. Lane: `@slop/11-25-26` (PR #3662).

## What changed

The branch adds two workspaces through `bun run beep create-package`: the lab app
`@beep/social-mapper` (`apps/labs/social-mapper`) and the driver `@beep/playwright`
(`packages/drivers/playwright`). Neither has a reviewed cache subject yet, so
`bun run beep cache audit` reports every cached task of both as `unreviewed-expansion`:

- `@beep/playwright`: `build`, `check`, `docgen`, `doctest`, `lint`, `lint:deprecated-apis`,
  `lint:jsdoc`, `lint:laws`, `test`.
- `@beep/social-mapper`: `build`, `check`, `doctest`, `lint`, `lint:deprecated-apis`,
  `lint:laws`, `test`.

Adding the two manifests appends one policy input line per workspace to the root `turbo.json`
task `//#lint:policy-fingerprint` and rewrites the policy tools fingerprint, which the audit
reports as `configuration-drift` on that task. `apps/labs/social-mapper/turbo.json` is the
per-package override the generator emits for the app's tasks.

## Review

The two new subjects carry only the generated script words and the generated per-package Turbo
configuration; no task declares an output, an environment variable or a passthrough beyond what
`create-package` emits for a lab app and a driver package. The root subject is re-recorded for
the two added policy input lines and nothing else. All three are recorded on the live
`.bun-version` profile under the existing epoch and lint scope. The record grants no
qualification and adds no exception row.

## Subjects

`//`, `@beep/playwright`, `@beep/social-mapper`.
