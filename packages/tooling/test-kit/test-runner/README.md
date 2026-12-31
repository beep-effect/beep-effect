# @beep/test-runner

Instrumented Effect Vitest runner without application package dependencies

## Installation

```bash
bun add @beep/test-runner
```

## Usage

```ts
import { it } from "@beep/test-runner"
import { assertTrue } from "@effect/vitest/utils"
import * as Effect from "effect/Effect";
it.effect("runs with a watchdog", () => Effect.sync(() => assertTrue(true)))
```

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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/test-runner` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT

The runner, property helpers and memory filesystem share one package. Foundation tests can use them without a workspace dependency cycle. Import the filesystem from `@beep/test-runner/MemoryFileSystem` and property settings from `@beep/test-runner/FastCheckRuns`.

Import `fixtureDefect` and `fixtureTerminal` from `@beep/test-runner/Fixture`. Use `fixtureDefect(message)` when an unexpected call should stop the test with a tagged defect. Use `fixtureTerminal()` for a silent 80 by 24 terminal. Supply `columns` or `readLine` effects to script a command and `message` to customize failures for unscripted input and subscriptions.

`@beep/test-runner/test/Vitest` is a source-only controlled-clock seam. Its exact
published export and the `test/*` wildcard are blocked.

## Contributor boundaries

- This package must not depend on another workspace package, including through its tests:
  the foundation packages test with it.
- `src/internal/generated/RegistryTerms.ts` is written by
  `bun run beep identity registry --write`. Never edit it by hand, and never import an
  identity composer in its place.

## MemoryFileSystem compatibility

The Linux reference for `realPath` is Effect's Node adapter on the version in
`.nvmrc`. Node 24.22.1 resolves dot segments in the input before following
links. With `/link` pointing to `/dir/sub`, `realPath("/link/..")` returns
`/`, while reading `/link/../package.json` opens `/dir/package.json`.
Ordinary reads, opens and stats still traverse each component in order.

Recheck the Node integration cases when changing the pin. On Node 26.15.1,
`realPath("/link/..")` returned `/dir`, and `realPath("/missing/..")` failed
with `ENOENT` where Node 24 returned `/`. Keep that choice local to `realPath`.

When upgrading Effect, register each new filesystem method in the fault
wrapper. The argument to `FileSystem.make` checks the primitive methods and
the derived table checks the remaining methods. Forwarding the base with a
spread can hide a missing interceptor.

An open descriptor keeps its inode alive after the last name is removed.
Closing the descriptor releases that reference once through its scope finalizer.
Directory copies check depth and entry kinds before changing shared destination
subtrees. Cloning a new subtree still enforces its own depth limit.

## Parameterized Effect tests

The Vitest collector formats each row and delegates its callback to the original
Effect tester. The tester runs the returned Effect. Passing that callback directly
to a standard Vitest test would leave the Effect unevaluated.
