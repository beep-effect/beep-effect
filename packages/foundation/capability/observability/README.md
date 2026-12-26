# @beep/observability

A library containing utilities & modules for observability.

## Installation

```bash
bun add @beep/observability
```

## Usage

```ts
import { sanitizeSensitiveText } from "@beep/observability"
import { layerLocalLgtmServer } from "@beep/observability/server"
```

The root entrypoint is browser-safe and only exports the sensitive-text sanitizers.

- Use `@beep/observability/server` for OTLP and devtools wiring.
- Use `@beep/observability/catalog` to declare instruments and their attributes.
- Use `@beep/observability/strict` for the shape-only telemetry gate and its encrypted spool.

## Current Consumers

- `@beep/repo-cli` uses sensitive-text sanitizing and the local LGTM server layer.
- `@beep/palantiri` and `@beep/practice-kg-mcp` declare their instruments with the `/catalog` entrypoint.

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
