import * as BunSocket from "@effect/platform-bun/BunSocket"
import * as BunSocketServer from "@effect/platform-bun/BunSocketServer"
import { expect, layer } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as O from "effect/Option"
import * as Str from "effect/String"
import * as NetAddress from "effect/net/NetAddress"
import type * as Socket from "effect/socket/Socket"
import * as TestClock from "effect/testing/TestClock"

import { RefusingProxy } from "@beep/repo-cli/test/Vendor"

import { decoder, isText } from "./support/VendorAlchemy.ts"

const established = "HTTP/1.1 200 Connection Established\r\n\r\n"

const textOf = (chunks: ReadonlyArray<Uint8Array | string>) =>
  A.join(
    A.map(chunks, (chunk) => (isText(chunk) ? chunk : decoder.decode(chunk))),
    ""
  )

const readUntil = Effect.fnUntraced(function* ({
  reader,
  wanted,
  read
}: {
  readonly reader: Socket.Reader
  readonly wanted: string
  readonly read: string
}): Effect.fn.Return<string, Socket.SocketError> {
  const pulled = yield* reader.pull
  const text = `${read}${textOf(pulled)}`
  return Str.includes(wanted)(text) ? text : yield* readUntil({ reader, wanted, read: text })
})

const portOf = (address: NetAddress.SocketAddress) =>
  O.getOrThrow(O.liftPredicate(NetAddress.isInetAddress)(address)).port

const echoServer = Effect.gen(function* () {
  const server = yield* BunSocketServer.make({ port: 0, host: "127.0.0.1" })
  yield* Effect.forkScoped(
    server.run(
      Effect.fnUntraced(function* (socket: Socket.Socket) {
        const reader = yield* socket.reader
        const writer = yield* socket.writer
        return yield* Effect.forever(Effect.flatMap(reader.pull, (chunks) => writer.writeAll(chunks)))
      }, Effect.scoped)
    )
  )
  return portOf(server.address)
})

const connected = Effect.fnUntraced(function* (port: number) {
  const socket = yield* BunSocket.makeNet({ host: "127.0.0.1", port })
  return { reader: yield* socket.reader, writer: yield* socket.writer }
})

const opened = RefusingProxy.use((service) => service.open)

const verdicts = (proxy: Effect.Success<typeof opened>) =>
  Effect.map(
    proxy.asked,
    A.map((one) => [one.verdict, one.host])
  )

layer(RefusingProxy.layer)("vendor alchemy refusing proxy", (it) => {
  it.effect("tunnels a CONNECT to its host and passes on the bytes sent with it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const echo = yield* echoServer
        const proxy = yield* opened
        const { reader, writer } = yield* connected(proxy.port)
        yield* writer.write(`CONNECT 127.0.0.1:${echo} HTTP/1.1\r\nHost: 127.0.0.1:${echo}\r\n\r\nearly`)
        const early = yield* readUntil({ reader, wanted: "early", read: "" })
        expect(early).toBe(`${established}early`)
        yield* writer.write("later")
        const later = yield* readUntil({ reader, wanted: "later", read: "" })
        expect(later).toBe("later")
        const asked = yield* verdicts(proxy)
        expect(asked).toEqual([["Reached", "127.0.0.1"]])
      })
    )
  )

  it.effect("tunnels a CONNECT that sent nothing after its head", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const echo = yield* echoServer
        const proxy = yield* opened
        const { reader, writer } = yield* connected(proxy.port)
        yield* writer.write(`CONNECT 127.0.0.1:${echo} HTTP/1.1\r\n`)
        yield* writer.write(`Host: 127.0.0.1:${echo}\r\n\r\n`)
        const opening = yield* readUntil({ reader, wanted: "\r\n\r\n", read: "" })
        expect(opening).toBe(established)
        yield* writer.write("ping")
        const echoed = yield* readUntil({ reader, wanted: "ping", read: "" })
        expect(echoed).toBe("ping")
      })
    )
  )

  it.effect("closes a tunnel that carries nothing for five minutes", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const echo = yield* echoServer
        const proxy = yield* opened
        const { reader, writer } = yield* connected(proxy.port)
        yield* writer.write(`CONNECT 127.0.0.1:${echo} HTTP/1.1\r\n\r\nping`)
        const opening = yield* readUntil({ reader, wanted: "ping", read: "" })
        expect(opening).toBe(`${established}ping`)
        yield* TestClock.adjust("301 seconds")
        const ended = yield* Effect.exit(reader.pull)
        expect(Exit.isFailure(ended)).toBe(true)
      })
    )
  )

  const unreached: ReadonlyArray<readonly [string, string, string]> = [
    ["a CONNECT without a port", "CONNECT example.test HTTP/1.1\r\n\r\n", "example.test"],
    ["a CONNECT with a port that is not a number", "CONNECT example.test:https HTTP/1.1\r\n\r\n", "example.test"]
  ]

  for (const [title, request, host] of unreached) {
    it.effect(`records ${title} and closes it without a tunnel`, () =>
      Effect.scoped(
        Effect.gen(function* () {
          const proxy = yield* opened
          const { reader, writer } = yield* connected(proxy.port)
          yield* writer.write(request)
          const ended = yield* Effect.exit(reader.pull)
          expect(Exit.isFailure(ended)).toBe(true)
          const asked = yield* verdicts(proxy)
          expect(asked).toEqual([["Reached", host]])
        })
      )
    )
  }

  it.effect("refuses a request line without a target as plain HTTP", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const proxy = yield* opened
        const { reader, writer } = yield* connected(proxy.port)
        yield* writer.write("NONSENSE\r\n\r\n")
        const refusal = yield* readUntil({ reader, wanted: "\r\n\r\n", read: "" })
        expect(refusal).toContain("HTTP/1.1 403")
        const asked = yield* verdicts(proxy)
        expect(asked).toEqual([["RefusedPlainHttp", ""]])
      })
    )
  )

  it.effect("records nothing for a client that leaves before its head ends", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const proxy = yield* opened
        yield* Effect.scoped(
          Effect.flatMap(connected(proxy.port), ({ writer }) => writer.write("CONNECT example.test:443 HTTP/1.1\r\n"))
        )
        const { reader, writer } = yield* connected(proxy.port)
        yield* writer.write("GET http://example.test/ HTTP/1.1\r\n\r\n")
        const refusal = yield* readUntil({ reader, wanted: "\r\n\r\n", read: "" })
        expect(refusal).toContain("HTTP/1.1 403")
        const asked = yield* verdicts(proxy)
        expect(asked).toEqual([["RefusedPlainHttp", "http://example.test/"]])
      })
    )
  )
})
