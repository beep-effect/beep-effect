# Agent Guide

`@beep/duckdb` is the driver-level DuckDB runtime over `@duckdb/node-api`: the
`DuckDb` service (JSON rows, named `$param` records) and its `DuckDbAdapter`
contract.

It owns technical DuckDB failures (`DuckDbError`, whose cause is a classified
`SqlError`) and the connection and instance lifecycle. It does not own product
schemas, retention rules or projections.

Layout: public modules in `src/*.ts`; everything else in `src/internal/`
(`classify`, `native`, `gate`, `transaction`), which is not exported
(`"./internal/*": null`). An internal module exports only what another `src/`
module imports: fallow dead-code is a blocking lane with a zero baseline.

User-facing semantics are in `README.md`. Keep the two files in step.

## Design decisions

| decision | reason | reversal |
| --- | --- | --- |
| Error reasons come from DuckDB message prefixes (table in `README.md` and `src/internal/classify.ts`); the raw native error stays in `reason.cause` | grounded in observed messages | change the table in `classify.ts` |
| All file opens, READ_ONLY included, go through `DuckDBInstance.fromCache`; `:memory:` stays private (#2086) | two read-write instances of one file in one process lose writes; a private READ_ONLY instance beside a writer reads wrong blocks after a checkpoint and drops the process file lock on close | restore private READ_ONLY instances only after proving block and lock safety |
| Mixed READ_ONLY and read-write opens of one file in one process are refused in either order; the later service fails its first statement with `DuckDbError` | `fromCache` refuses conflicting configurations | close every reader first, or share the read-write service |
| One op lock per connection and an interrupt canceller that waits for the native call to settle, around every native call | `interrupt()` is connection-wide and a late interrupt hits the next statement | none (correctness) |
| `COMMIT` is refused after DuckDB aborted the transaction: the transaction client records statement failures and interruptions and runs `ABORT_PROBE_SQL` first | DuckDB accepts that `COMMIT` and discards every write | none (correctness) |
| `DuckDbError.message` carries the native diagnostic of a failed statement when no explicit message is given | the native text is otherwise two levels down, in `cause.reason.cause` | keep the generic default message |
| `threads`, `memory_limit` and `temp_directory` stay in `databaseOptions`; there is no default temp directory | a default needs a path policy the driver does not own | typed fields |
| `ResolvedInstance` uses `Data.Class`, not a schema | it holds internal state, never wire data | a schema |
| File-backed tests live in `test/DuckDb.service.test.ts` | any other file would add an EV010 effect-vitest row | new file plus an accepted row |

## Known hazards

- **READ_ONLY beside a read-write open of the same file is refused.** Readers
  in the same process must share the read-write service. Law-practice does this
  for projection scans, email headers and contextual claims lookups (#2086). A
  process that opens a reader first cannot write until every reader closes.
- **Two opens of one file with different `databaseOptions`** fail with
  `Connection Error ... different configuration`.
- **`decimalValue(number, w, s)` that overflows** crashes Bun when bound.

## Upgrade notes

On an `@duckdb/node-api` bump, check the native messages behind the
classification cases in `test/DuckDb.service.test.ts`.
