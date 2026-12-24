# @beep/sqlite

Driver-level SQLite client via @effect/sql-sqlite-bun with typed failures

## Installation

```bash
bun add @beep/sqlite
```

## Usage

The driver runs on Bun only: `@effect/sql-sqlite-bun` opens databases through `bun:sqlite`.

```ts
import { make } from "@beep/sqlite"
import * as Effect from "effect/Effect"
import * as Reactivity from "effect/reactivity/Reactivity"

const program = Effect.gen(function* () {
  const sql = yield* make({ filename: ":memory:" })
  return yield* sql`SELECT 1 AS one`
}).pipe(Effect.scoped, Effect.provide(Reactivity.layer))
```

The client stays open until its scope closes. A database that cannot be opened fails with `SqliteError`, whose `operation` is `connect`.

### Cleanup on touch

`@beep/repo-cli` and `@beep/test-utils` import `@effect/sql-sqlite-bun` directly today. When you next change their SQLite wiring, move them onto `@beep/sqlite`.

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Integration test
bun run test:integration

# Lint
bun run lint:fix
```

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/sqlite` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
