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

## Current Consumers

- The practice KG bundle test imports `@beep/observability/server` to prove the host rejects it.
- The boundary test uses `sanitizeSensitiveText` to redact compiler diagnostics.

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
