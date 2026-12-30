import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as Statement from "effect/sql/Statement"

import { openVerdictWriter } from "@beep/review-host"
import { make } from "@beep/sqlite"

import { action, frozen } from "./Writer.fixture.ts"

const pause = (marker: string) =>
  Console.log(marker).pipe(
    Effect.andThen(Effect.sleep("1 minute")),
    Effect.andThen(Effect.die("Parent did not stop writer"))
  )

const intercept: Statement.Transformer = (statement) =>
  Str.includes("FROM review_actions JOIN review_writer")(statement.compile()[0])
    ? pause("before-commit")
    : Effect.succeed(statement)

const run = Effect.gen(function* () {
  const mode = process.argv[2]
  if (mode !== "before-commit" && mode !== "after-commit") return yield* Effect.die("Missing crash checkpoint")
  const sql = yield* make({ filename: "synthetic.sqlite" })
  const writer = yield* openVerdictWriter(yield* frozen).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const send = writer.send("withdraw", action)
  const result = yield* mode === "before-commit"
    ? Effect.provideService(send, Statement.CurrentTransformer, intercept)
    : send
  if (result._tag !== "Accepted") return yield* Effect.die("Expected an accepted withdrawal")
  return yield* pause("after-commit")
})

await Effect.runPromise(run.pipe(Effect.scoped, Effect.provide(Layer.merge(Reactivity.layer, Digest.layerWebCrypto))))
