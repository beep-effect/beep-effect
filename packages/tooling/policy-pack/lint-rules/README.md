# @beep/lint-rules

The repository uses oxlint for code and documentation. Run `bun run lint:oxlint` for code and `bun run lint:jsdoc` for documentation.

## Layout

| Path | Purpose |
| --- | --- |
| `src/rules/*.ts` | custom oxlint rules for path-aware or precisely fixable policies |
| `test/oxlint-sources.ts` | inline invalid/valid cases and expected fixed output |
| `test/oxlint-harness.ts` | runs the custom plugin over many fixtures in one oxlint process |

## Contributor boundaries

- A new rule adds `src/rules/<rule>.ts`, its registration in `src/rules/index.ts`, invalid and
  valid fixtures in `test/oxlint-sources.ts`, and its entry in the root `oxlint.config.ts`.
  Fixed-output cases run through `test/oxlint-harness.ts`.
- A check that needs types or more than one file at a time stays in `ts-morph`.
