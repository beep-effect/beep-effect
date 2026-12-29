/**
 * A local HTTP proxy that refuses the build registry and passes every other host through, recording each request: the
 * install proof runs `bun install` behind it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as BunSocket from "@effect/platform-bun/BunSocket"
import * as BunSocketServer from "@effect/platform-bun/BunSocketServer"
import * as A from "effect/Array"
import * as Bytes from "effect/Bytes"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import type * as Scope from "effect/Scope"
import * as Str from "effect/String"
import * as NetAddress from "effect/net/NetAddress"
import type * as Socket from "effect/socket/Socket"

import { $RepoCliId } from "@beep/identity/packages"
import { DomainError } from "@beep/repo-utils"

import type { ProxyVerdict } from "../Vendor.schemas.ts"
import { ProxyAsked } from "../Vendor.schemas.ts"
import { isRegistryHost } from "./AlchemyVendor.rules.ts"

const $I = $RepoCliId.create("commands/Vendor/internal/RefusingProxy.service")

/**
 * A proxy that is listening, and what it has been asked so far.
 *
 * @category models
 * @since 0.0.0
 */
export interface OpenProxy {
  readonly port: number
  readonly asked: Effect.Effect<ReadonlyArray<ProxyAsked>>
}

/**
 * Opens a refusing proxy for the life of a scope.
 *
 * @category services
 * @since 0.0.0
 */
export interface RefusingProxyShape {
  readonly open: Effect.Effect<OpenProxy, DomainError, Scope.Scope>
}

const encoder = new TextEncoder()
const refusal = encoder.encode("HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n")
const established = encoder.encode("HTTP/1.1 200 Connection Established\r\n\r\n")
const latin1 = new TextDecoder("latin1")
const idle = Duration.seconds(300)

const joined = (chunks: ReadonlyArray<Uint8Array | string>): Uint8Array =>
  Bytes.concat(A.map(chunks, (chunk) => (typeof chunk === "string" ? encoder.encode(chunk) : chunk)))

const headOf = Effect.fnUntraced(function* ({
  reader,
  read
}: {
  readonly reader: Socket.Reader
  readonly read: Uint8Array
}): Effect.fn.Return<O.Option<{ readonly head: string; readonly rest: Uint8Array }>> {
  const text = latin1.decode(read)
  const end = Str.indexOf("\r\n\r\n")(text)
  if (O.isSome(end)) return O.some({ head: Str.slice(0, end.value)(text), rest: read.subarray(end.value + 4) })
  const piece = yield* Effect.option(reader.pull)
  if (O.isNone(piece)) return O.none()
  return yield* headOf({ reader, read: joined([read, ...piece.value]) })
})

const pumped = ({ from, to }: { readonly from: Socket.Reader; readonly to: Socket.Writer }) =>
  Effect.forever(
    from.pull.pipe(
      Effect.timeoutOrElse({ duration: idle, orElse: () => Effect.fail("idle") }),
      Effect.flatMap((chunks) => to.writeAll(chunks))
    )
  )

const PortText = S.String.check(S.isPattern(/^\s*\d+\s*$/u)).pipe(
  S.decodeTo(
    S.Int,
    SchemaTransformation.transform({
      decode: (text: string) => Number.parseInt(text, 10),
      encode: (port: number) => `${port}`
    })
  )
)
const decodePort = S.decodeOption(PortText)

const Request = S.TaggedUnion({
  Connect: { host: S.String, port: S.Option(S.Int) },
  Plain: { target: S.String }
})

const requestOf = (head: string) => {
  const words = Str.split(A.headNonEmpty(Str.split(head, "\r\n")), " ")
  const target = O.getOrElse(A.get(words, 1), () => "")
  if (A.headNonEmpty(words) !== "CONNECT") return Request.cases.Plain.make({ target })
  const colon = Str.lastIndexOf(":")(target)
  return Request.cases.Connect.make({
    host: O.match(colon, { onNone: () => target, onSome: (at) => Str.slice(0, at)(target) }),
    port: O.flatMap(colon, (at) => decodePort(Str.slice(at + 1)(target)))
  })
}

/**
 * A local proxy for `bun install` that answers HTTP 403 to the build registry and to any plain HTTP request, and
 * tunnels every other `CONNECT`.
 *
 * **Example** (Open a proxy)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { RefusingProxy } from "@beep/repo-cli/test/Vendor"
 *
 * const port = Effect.scoped(Effect.map(RefusingProxy.use((proxy) => proxy.open), (open) => open.port))
 * console.log(Effect.isEffect(port)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class RefusingProxy extends Context.Service<RefusingProxy, RefusingProxyShape>()($I`RefusingProxy`) {
  static readonly layer = Layer.sync(RefusingProxy, () => {
    const open: RefusingProxyShape["open"] = Effect.gen(function* () {
      const server = yield* BunSocketServer.make({ port: 0, host: "127.0.0.1" }).pipe(
        Effect.mapError((cause) => DomainError.newMessage(`The proxy could not listen: ${Formatter.format(cause)}`))
      )
      if (!NetAddress.isInetAddress(server.address)) {
        return yield* DomainError.newMessage("The proxy was given no port")
      }
      const asked = yield* Ref.make<ReadonlyArray<ProxyAsked>>([])
      const remember = (verdict: ProxyVerdict, host: string) =>
        Ref.update(asked, A.append(ProxyAsked.make({ verdict, host })))
      const serve = Effect.fn("RepoCli.Vendor.proxyServe")(
        function* (client: Socket.Socket): Effect.fn.Return<void, Socket.SocketError | string, Scope.Scope> {
          const reader = yield* client.reader
          const writer = yield* client.writer
          const request = yield* headOf({ reader, read: new Uint8Array(0) })
          if (O.isNone(request)) return
          const asks = requestOf(request.value.head)
          if (Request.guards.Plain(asks)) {
            yield* remember("RefusedPlainHttp", asks.target)
            return yield* writer.write(refusal)
          }
          if (isRegistryHost(asks.host)) {
            yield* remember("Refused", asks.host)
            return yield* writer.write(refusal)
          }
          yield* remember("Reached", asks.host)
          if (O.isNone(asks.port)) return
          const upstream = yield* BunSocket.makeNet({
            host: asks.host,
            port: asks.port.value,
            openTimeout: Duration.seconds(60)
          })
          const upstreamReader = yield* upstream.reader
          const upstreamWriter = yield* upstream.writer
          yield* writer.write(established)
          if (request.value.rest.byteLength > 0) yield* upstreamWriter.write(request.value.rest)
          return yield* Effect.raceFirst(
            pumped({ from: reader, to: upstreamWriter }),
            pumped({ from: upstreamReader, to: writer })
          )
        },
        Effect.scoped,
        Effect.ignore({ log: "Debug", message: "a request to the proxy ended in a failure" })
      )
      yield* Effect.forkScoped(server.run(serve))
      return { port: server.address.port, asked: Ref.get(asked) }
    })
    return RefusingProxy.of({ open })
  })
}
