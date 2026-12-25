# @beep/file-processing

Archive export contracts, path-safety operations and secret scrubbing.

## Capability boundary

`@beep/file-processing` contains runtime-neutral schemas for source artifacts
and archive export, and reusable path-safety operations expressed through
Effect's platform-neutral `FileSystem` and `Path` services. Process and
engine-specific behavior belongs in consuming packages.

Its consumers are:

- `@beep/libpff` for PST archive export.
- `@beep/corpus-restore` for the archive export contracts its mail restore runs.
- `@beep/repo-cli` and `@beep/repo-cli-kit` for path containment and
  root-pinned packet and artifact writes that reject root symlink swaps.
- `@beep/law-practice-server` for root-pinned file reads.

`resolvePathWithinRoot` canonicalizes its configured root on each invocation.
Long-lived services that canonicalize an authority root during layer
construction use `resolvePathWithinCanonicalRoot` and
`writeFileWithinCanonicalRootAtomically` instead. Those operations never
re-resolve the authority root, so replacing its lexical path with an escaping
symlink fails candidate containment instead of transferring authority.

## Installation

```bash
bun add @beep/file-processing
```

## Usage

```ts
import { PathSafety } from "@beep/file-processing"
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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/file-processing` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
