# @beep/observability

A library containing utilities & modules for observability.

## Installation

```bash
bun add @beep/observability
```

## Usage

```ts
import { layerLocalLgtmServer } from "@beep/observability/server"
```

The catalog is browser-safe.

- Use `@beep/observability/server` for OTLP and devtools wiring.
- Use `@beep/observability/catalog` to declare instruments and their attributes.

## Current Consumers

- The practice KG bundle test imports `@beep/observability/server` to prove the host rejects it.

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
