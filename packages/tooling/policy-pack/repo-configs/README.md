# @beep/repo-configs

Shared tooling configuration and policy data for the beep-effect monorepo.

## Installation

```bash
bun add @beep/repo-configs
```

## Usage

The repository documentation lint lane uses repo-owned oxlint rules in `@beep/lint-rules`:

```sh
bun run lint:jsdoc
bunx oxlint --config .oxlintrc.docs.json packages/tooling/library/repo-utils/src
```

Both documentation and deprecated-API lint run on oxlint.

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Lint
bun run lint:fix
```

## License

MIT
