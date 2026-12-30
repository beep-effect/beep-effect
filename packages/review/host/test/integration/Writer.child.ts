import * as NodeStdio from "@effect/platform-node/NodeStdio"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as Statement from "effect/sql/Statement"

import { LockBatch } from "@beep/review-domain"
import { openVerdictWriter } from "@beep/review-host"
import { make } from "@beep/sqlite"

import { action, frozen } from "./Writer.fixture.ts"

const pause = (marker: string) =>
  Console.log(marker).pipe(
    Effect.andThen(Effect.sleep("1 minute")),
    Effect.andThen(Effect.die("Parent did not stop writer"))
  )

const hold = Effect.gen(function* () {
  const io = yield* Stdio.Stdio
  yield* Console.log("holding")
  const release = yield* io.stdin.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  if (!O.contains(release, "commit")) return yield* Effect.die("Missing commit signal")
}).pipe(Effect.provide(NodeStdio.layer), Effect.orDie)

const intercept =
  (checkpoint: Effect.Effect<void>): Statement.Transformer =>
  (statement) =>
    Str.includes("FROM review_actions JOIN review_writer")(statement.compile()[0])
      ? Effect.as(checkpoint, statement)
      : Effect.succeed(statement)

const run = Effect.gen(function* () {
  const mode = process.argv[2]
  const competing = mode === "hold-lock" || mode === "hold-withdraw"
  if (!competing && mode !== "before-commit" && mode !== "after-commit") return yield* Effect.die("Missing checkpoint")
  const sql = yield* make({ filename: "synthetic.sqlite" })
  const input = yield* frozen
  const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const send =
    mode === "hold-lock"
      ? writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
      : writer.send("withdraw", action)
  const checkpoint = competing ? hold : pause("before-commit")
  const result = yield* mode === "after-commit"
    ? send
    : Effect.provideService(send, Statement.CurrentTransformer, intercept(checkpoint))
  if (result._tag !== "Accepted") return yield* Effect.die("Expected an accepted action")
  if (mode === "after-commit") return yield* pause("after-commit")
})

await Effect.runPromise(run.pipe(Effect.scoped, Effect.provide(Layer.merge(Reactivity.layer, Digest.layerWebCrypto))))
