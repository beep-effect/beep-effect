# @beep/duckdb

DuckDB driver for the repo: the `DuckDb` service over `@duckdb/node-api`. It
runs SQL, returns rows as JSON values and takes positional or named `$param`
parameters.

The package owns the technical boundary to DuckDB: instances, connections,
interruption and error classification. Domain packages own their schemas,
retention rules and projections.

Versions: effect 4.2.2, `@duckdb/node-api` 2.0.1-r.2 (engine 2.0.1).

## Quick start

```ts
import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb"
import * as Effect from "effect/Effect"

const program = Effect.gen(function* () {
  const duckdb = yield* DuckDb
  yield* duckdb.run("CREATE TABLE people (id INTEGER PRIMARY KEY, name VARCHAR)")
  yield* duckdb.run("INSERT INTO people VALUES ($id, $name)", { id: 1, name: "Ada" })
  return yield* duckdb.query("SELECT * FROM people")
}).pipe(Effect.provide(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath: ":memory:" }))))

Effect.runPromise(program).then(console.log) // [{ id: 1, name: "Ada" }]
```

| Entry point | Use |
| --- | --- |
| `DuckDb.makeNodeLayer(options)` | The native service. It opens the database at the first statement and closes it with the layer scope |
| `DuckDb.makeLayer(adapter)` | The service over any `DuckDbAdapter`, for tests and other hosts |

`DuckDbConnectionOptions` has two fields: `databasePath` (a file path, or
`":memory:"` for a private in-memory database) and `databaseOptions` (native
instance options passed through unchanged, such as `threads`, `memory_limit`,
`temp_directory` and `access_mode`).

## Rows and parameters

- Rows are JSON values decoded by `DuckDbRows`. A 64-bit integer is a string,
  so `count(*)` reads as `"0"`. Cast it (`count(*)::INTEGER`) for a number.
- Parameters are a positional array or a record of named `$param` values. They
  go straight to `@duckdb/node-api`, which picks the DuckDB type.

## Statements

- Native calls on one service are serialized. DuckDB runs one statement at a
  time on a connection.
- Interrupting a caller interrupts the native statement and waits until it has
  settled. The connection stays usable.
- The layer closes its connection only after a statement still running at
  teardown settles. A statement that starts later fails.

## Transactions

- `withTransaction(use)` runs `BEGIN`, gives `use` a transaction client and
  runs `COMMIT`, or `ROLLBACK` when `use` fails or is interrupted.
- `withTransaction` on a transaction client runs inside the outer transaction.
  DuckDB 2.0 has no savepoints.
- DuckDB aborts a transaction after many statement failures, and `COMMIT` would
  then discard every write without an error. When a statement failed or was
  interrupted, even if `use` swallowed that, the service probes the transaction
  before `COMMIT`. If DuckDB aborted it, the service rolls back and fails with
  `DuckDbError` (operation `withTransaction`).

## Instances and read-only opens

- File-backed opens go through DuckDB's process-wide instance cache, so all
  layers of one file share one database. `":memory:"` is always private.
- One process cannot hold a file read-write and `READ_ONLY` at the same time.
  In either order the later open is refused: its first statement fails with
  `DuckDbError` (`Failed to open DuckDB connection.`, with DuckDB's `Can't open
  a connection to same database file with a different configuration` as the
  cause). Readers of a file the process also writes share the read-write
  service. `READ_ONLY` opens without a writer share one cached database.
- Opening one file twice with different `databaseOptions` is refused in the
  same way.

## Errors

Every failure is a `DuckDbError` with the `operation`, the `statement` and the
`databasePath` where they are known. For a failed statement `message` holds the
native text and `cause` is an `effect/sql` `SqlError`, whose `reason.cause` is
the native error.

| DuckDB message | Reason |
| --- | --- |
| `INTERRUPT Error` | `StatementTimeoutError` |
| duplicate key on a primary key or unique constraint | `UniqueViolation` (with `constraint`) |
| other `Constraint Error` (NOT NULL, CHECK, FOREIGN KEY) | `ConstraintError` |
| commit conflict, `Conflict on`, `Transaction conflict`, catalog write-write conflict | `SerializationError` |
| write in a read-only transaction, read-only attach, permission denied | `AuthorizationError` |
| `Could not set lock on file` | `LockTimeoutError` |
| `Connection Error`, closed instance or connection | `ConnectionError` |
| `Parser`, `Catalog`, `Binder Error` | `SqlSyntaxError` |
| anything else | `UnknownError` |

## Development

```bash
bun run check
bun run test
bun run lint
```

Design decisions and known hazards are in [`AGENTS.md`](./AGENTS.md).
