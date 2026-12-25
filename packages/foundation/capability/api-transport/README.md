# @beep/api-transport

The shared error for a governed HTTP boundary that refuses a destination.

## Consumer

`packages/ontology/server` imports `EgressDenied`.

## Egress denial vocabulary

`EgressDenied` is a deliberately reason-free tagged error: a governed egress
boundary that refuses a destination tells the caller only THAT it refused —
the bounded denial reason stays with the refusing policy's own record keeping
and the server log, never the agent-facing channel. This package is its home
as shared transport *vocabulary*, not as an enforcement seam.

The `ontology_publish_provenance` handler in `packages/ontology/server` matches
`EgressDenied` inside the `TransportError` cause and returns a typed refusal
through its `failureMode: "return"` envelope. The refusal is byte-identical to a
tier-gate refusal, so a destination denial cannot be told apart from an
operation denial. An application supplies the policy `fetch` through the
`FetchHttpClient.Fetch` reference.

## Installation

```bash
bun add @beep/api-transport
```

## Usage

```ts
import { EgressDenied } from "@beep/api-transport"

const denial = EgressDenied.make({})

console.log(EgressDenied.is(denial)) // true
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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/api-transport` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
