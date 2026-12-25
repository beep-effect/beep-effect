# @beep/skill-contract

A schema for datetime text. `IsoDateTimeString` trims the text, checks that
`DateTime.make` parses it, and keeps it as written.

## Current consumers

- `@beep/repo-cli` uses it for `archivedAt` in the worktree residue manifest.

## Installation

```bash
bun add @beep/skill-contract
```

## Usage

```ts
import { IsoDateTimeString } from "@beep/skill-contract"
import * as S from "effect/Schema"

const archivedAt = S.decodeUnknownOption(IsoDateTimeString)("2026-08-24T00:00:00Z")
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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/skill-contract` or other `@beep/*` aliases.

## License

MIT
