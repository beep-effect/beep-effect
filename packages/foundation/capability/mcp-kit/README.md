# @beep/mcp-kit

Reusable MCP host-construction kit: credential-keyed toolkit composition, the
`api_key_required` envelope, progressive field-tier projection, span hygiene,
and the in-repo MCP `2026-07-28` client — built natively on `effect/ai`
(`Tool`, `Toolkit`, `McpServer`, `McpSchema`) at `effect@4.0.0-rc.117`. The kit targets one protocol revision, the stateless
`2026-07-28` adapter, and owns the two protocol lists a host chooses from:
`statelessMcpProtocols` for a host only stateless clients reach, and
`handshakeMcpProtocols` (stateless first, then the handshake-era adapters) for
a host that a handshake client such as Claude Desktop launches.

## Consumers

Each importer, what it uses and the
protocol its host serves (`rg -n '"@beep/mcp-kit' --glob package.json`):

| Consumer | Uses it for | Protocol state |
| --- | --- | --- |
| `packages/drivers/m365-mcp` | `sanitizedToolkit` (`OutboxServer.ts`), `annotateFourHints` (`OutboxTools.ts`); `conformance2026` and a kit-client-framed stdio test | `v2026_07_28` first, plus the handshake-era adapters |
| `packages/law-practice/server` (+ `apps/practice-kg-mcp`) | `handshakeMcpProtocols` (as `practiceKgMcpProtocols`), `composeGatedLayers`, `SourceAuthRegistration`, `sanitizedToolkit`, `CurrentMcpCaller` in tool handlers; `conformance2026` over a fixture bundle, compiled `.mcpb` smoke speaks `server/discover` and `initialize` | `v2026_07_28` first, plus the handshake-era adapters |
| `packages/law-practice/use-cases` | `annotateFourHints` on the practice-kg toolkit | n/a (toolkit definitions) |

The dispatch anchor (`CurrentMcpDispatchAnchor`) is a port: the application
provides it, tool handlers read it, the kit never interprets it.

## Deliverables

1. **`SourceAuth`** — schema-first per-source credential-gate registry
   (`{name, envVar, gate, signupUrl}`), plus `Config.redacted(envVar).pipe(Config.option)`
   resolution and mount/vanish decisions.
2. **`ToolkitComposition`** — folds credential-gated layers; `hard`-gated
   sources vanish at composition when their key is absent, `none`/`soft`
   sources always mount.
3. **`ApiKeyRequired`** — the typed `failureMode: "return"` envelope for
   `soft`/`none`-gated tools whose credential is absent at call time, and
   `translateApiKeyRequired`, the named error translator that keeps it a
   non-error `CallToolResult` at the kit protocol adapter (the envelope
   travels in `content[].text`; `structuredContent` is reserved for values
   that match the advertised `outputSchema`). Every other
   failure follows rc.117 upstream: declared failures are tool errors,
   invalid arguments are JSON-RPC `InvalidParams`.
4. **`FieldTier`** — named `minimal`/`balanced`/`complete` Schema projection
   tiers, null-stripping, columnar reshaping, and fetchable handles for
   oversized payloads.
5. **`SanitizedSpan`** — suppresses raw tool `parameters` from span
   attributes; `sanitizedToolkit` mirrors rc.117 `McpServer.registerToolkit`
   (strict decode, `inputSchema`/`outputSchema`, upstream failure
   classification) with dispatch wrapped in `withSanitizedToolSpan`, the
   caller dual-read below, and the `api_key_required` translation.
6. **`McpCaller`** — `McpCallerIdentity` (transport facts: the per-exchange
   `clientId`, an optional `mcp-session-id` echoed only by stateful
   transports) on `CurrentMcpCaller`, dual-read from `McpRequestContext`
   (every rc.117 dispatch) or `McpServerClient` (initialized legacy
   sessions); on a stateless dispatch the identity is `clientId` plus
   `sessionId: None`. `CurrentMcpDispatchAnchor` is the product-neutral,
   absent-by-default dispatch anchor app composition may provide.
7. **`ToolAnnotations`** — the four-hint (`readOnly`/`destructive`/
   `idempotent`/`openWorld`) annotation helper.
8. **`Version`** — `VERSION`, `MCP_PROTOCOL_VERSION` (`2026-07-28`) and the
   two protocol lists a kit host passes to `McpServer.layerStdio` /
   `McpServer.layerHttp`: `statelessMcpProtocols` (stateless clients only) and
   `handshakeMcpProtocols` (also answers the classic `initialize` a client
   such as Claude Desktop opens with).
9. **`@beep/mcp-kit/client`** — the kit-owned `2026-07-28` client:
    `McpClientRpcs` (`server/discover`, `tools/list`, `tools/call`,
    `prompts/list`, `prompts/get`, `resources/read`), the `_meta` keys and
    `MCP-Protocol-Version` / `Mcp-Method` / `Mcp-Name` injector, the
    `text/event-stream` unwrap, `layerProtocolHttp`, `layerProtocolNdjson`
    and `connect` (sends `server/discover` first).
10. **`@beep/mcp-kit/test/Conformance`** (test-only) — `conformance2026(host)`,
    the port of Effect's `2026-07-28` conformance arms a host is responsible
    for, run over HTTP and stdio through the kit client; plus the raw
    `ConformanceHttp` / `withStdioHost` harnesses.

## Installation

```bash
bun add @beep/mcp-kit
```

## Usage

```ts
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as McpServer from "effect/ai/McpServer"
import { composeGatedLayers, gatedLayer, sanitizedToolkit, SourceAuthRegistration, statelessMcpProtocols } from "@beep/mcp-kit"

const registration = SourceAuthRegistration.make({
  name: "Example Source",
  envVar: "EXAMPLE_API_KEY",
  gate: "hard",
  signupUrl: O.none()
})

const ExampleTool = Tool.make("example_tool", { success: S.String })
const ExampleToolkit = Toolkit.make(ExampleTool)
const exampleHandlers = ExampleToolkit.toLayer({ example_tool: () => Effect.succeed("ok") })
const exampleSourceLayer = sanitizedToolkit(ExampleToolkit).pipe(Layer.provide(exampleHandlers))

// Vanishes entirely when EXAMPLE_API_KEY is unset; mounts when present.
const registrations = composeGatedLayers(gatedLayer(registration, exampleSourceLayer))

// One protocol list for every kit host: the stateless 2026-07-28 adapter.
const hostLayer = registrations.pipe(
  Layer.provide(McpServer.layerStdio({ name: "example", version: "0.0.0", protocols: statelessMcpProtocols }))
)

void hostLayer
```

Talking to a `2026-07-28` host with the kit client. Build the protocol layer into a scope you
control and keep it open while you hold the connection: the layer owns the response router, so
`Effect.provide`-ing it around `connect` alone would drop every later call's response.

```ts
import { connect, layerProtocolHttp, McpHttpProtocolOptions } from "@beep/mcp-kit/client"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

const program = Effect.scoped(
  Effect.gen(function* () {
    const protocol = yield* Layer.build(
      layerProtocolHttp(McpHttpProtocolOptions.make({ url: "http://localhost/mcp" })).pipe(
        Layer.provide(FetchHttpClient.layer)
      )
    )
    const { discovery, rpc } = yield* connect.pipe(Effect.provideContext(protocol))
    const result = yield* rpc["tools/call"]({ name: "example_tool", arguments: {} })
    return { versions: discovery.supportedVersions, isError: result.isError }
  })
)
```

Over stdio, `layerProtocolNdjson` takes any line transport.

The conformance suite is available only in the workspace. The publish map excludes test helpers.
Install `@effect/vitest` as a development dependency of the host when using
`@beep/mcp-kit/test/Conformance`. The root and client modules do not require Vitest.
The following test runs the conformance suite against a host.

```ts
import { conformance2026 } from "@beep/mcp-kit/test/Conformance"
import * as Layer from "effect/Layer"

declare const registrations: Layer.Layer<never>;

conformance2026({
  name: "example",
  version: "0.0.0",
  registrations,
  tool: { name: "example_tool", arguments: {}, invalidArguments: { extra: 1 } }
})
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

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/mcp-kit` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT

## Contributor boundaries

Use `statelessMcpProtocols` for stateless clients and `handshakeMcpProtocols` when a client needs a handshake. Keep raw tool parameters out of spans. A client ID identifies one exchange. Only a stateful transport can supply a session ID.
