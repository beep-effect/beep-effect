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

## Slice filenames

[The file kind registry](src/rules/model-file-folder.ts) lists the owners of
each suffix. The `beep/model-file-folder` rule checks TypeScript source in
contract, domain, host, web and local packages. For example, a domain can
declare `Batch/commands/RecordVerdict.command.ts` and
`Batch/events/VerdictRecorded.event.ts`. A host can implement
`Review.adapter.ts` and expose its executable at `src/bin.main.ts`.

Use `.tsx` for components and screens and `.ts` for other kinds. Put IDs and
values under `values/`. Public barrels use `index.ts`. Private helpers use
camelCase under `internal/`, as in `internal/readRows.ts`. A web package
allows only `src/internal/identity.ts` there.

Four existing shared identity paths retain their names during migration.
Remove each entry from `legacyIdentityFiles` and its test when the replacement
preserves the import path and stored identifier.
