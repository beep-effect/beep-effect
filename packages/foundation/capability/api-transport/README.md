# @beep/api-transport

Shared hand-authored HTTP transport transformer (auth, rate-limit, retry) for
gov/legal data drivers, built on native `effect/http` primitives
(`HttpClient.mapRequest`, `HttpClient.withRateLimiter`, `HttpClient.retryTransient`
with a jittered exponential `Schedule`). Codegen never emits transport — value
models + operation descriptors stay in each driver's `src/_generated/*`, and
transport is composed here and applied via `HttpApiClient.make`'s `transformClient`
seam (keyed drivers) or over a raw `HttpClient` (keyless drivers).

## Consumer

`packages/ontology/server` imports `EgressDenied`. No package imports
`makeApiTransport`.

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
import * as Effect from "effect/Effect";
import * as RateLimiter from "effect/persistence/RateLimiter"
import { ApiAuth, ApiTransportOptions, makeApiTransport } from "@beep/api-transport"

const program = Effect.gen(function* () {
  const transport = yield* makeApiTransport(ApiTransportOptions.make({
    auth: ApiAuth.NoAuth(),
    key: "example",
    rateLimit: { limit: 1000, window: "1 hour" },
  }))
  return transport.transformClient
}).pipe(Effect.provide(RateLimiter.layerStoreMemory))

void program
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
