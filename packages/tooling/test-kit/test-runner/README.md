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

`@beep/test-runner/test/Vitest` is a source-only controlled-clock seam. Its exact
published export and the `test/*` wildcard are blocked.

## Contributor boundaries

- This package must not depend on another workspace package, including through its tests:
  the foundation packages test with it.
- `src/internal/generated/RegistryTerms.ts` is written by
  `bun run beep identity registry --write`. Never edit it by hand, and never import an
  identity composer in its place.
