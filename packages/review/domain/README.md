# @beep/review-domain

Review batch decisions, events and invariants.

## Use

```bash
bun add @beep/review-domain
```

```ts
import * as Package from "@beep/review-domain"
```

## Boundaries

Keep implementation details internal. Import other workspaces through their public exports.

## Verify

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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/review-domain` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
