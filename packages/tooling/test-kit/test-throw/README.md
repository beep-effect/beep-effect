# @beep/test-throw

The one throw a test writes: a test double that fails as the platform it stands for does

## Installation

```bash
bun add @beep/test-throw
```

## Usage

A test double that must fail the way the platform it stands for does calls `throwInTest` with what the platform
throws, so no test writes a `throw` statement itself:

```ts
import { throwInTest } from "@beep/test-throw"

const refused = (): never => throwInTest(new Error("renderer failed"))
```

A test that only needs to stop on its own guard calls `expect.unreachable` instead.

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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/test-throw` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
