import * as NodeStdio from "@effect/platform-node/NodeStdio"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as Statement from "effect/sql/Statement"

import * as Domain from "@alchemy.run/domain"

import { LockBatch, Review } from "@beep/review-domain"
import { CurrentAnswersLive } from "@beep/review-domain/Question/CurrentAnswers.query"
import { QuestionsDueLive } from "@beep/review-domain/Question/QuestionsDue.query"
import { LatestByItemLive } from "@beep/review-domain/ReviewBatch/LatestByItem.query"
import { LatestVerdictsLive } from "@beep/review-domain/ReviewBatch/LatestVerdicts.projection"
import { OpenItemsLive } from "@beep/review-domain/ReviewBatch/OpenItems.query"
import { VerdictRowsMemory } from "@beep/review-domain/ReviewBatch/VerdictRows.memory"
import { VerdictRows } from "@beep/review-domain/ReviewBatch/VerdictRows.port"
import { openVerdictWriter, resumeVerdictImport, sealVerdictJournal } from "@beep/review-host"
import { replayVerdictJournal } from "@beep/review-host/VerdictWriter.host"
import { make } from "@beep/sqlite"

import { action, frozen, twoRows } from "./Writer.fixture.ts"

class WriterFixtureError extends S.TaggedError<WriterFixtureError, { readonly brand: unique symbol }>()(
  "WriterFixtureError",
  { message: S.String }
) {}

const fixtureDefect = (message: string) => Effect.die(WriterFixtureError.make({ message }))

const pause = (marker: string) =>
  Console.log(marker).pipe(
    Effect.andThen(Effect.sleep("1 minute")),
    Effect.andThen(fixtureDefect("Parent did not stop writer"))
  )

const interruptedProjection = LatestVerdictsLive.pipe(
  Layer.updateService(VerdictRows, (index) =>
    VerdictRows.of({
      latest: index.latest,
      applyBatch: Effect.fn("VerdictRows.applyBatch")(function* (rows) {
        yield* index.applyBatch(rows)
        const latest = yield* index.latest
        const item = HashMap.get(latest, "x")
        if (O.isSome(item) && item.value.revision === 8 && item.value.judgment.verdict === "withdrawn") {
          return yield* pause("during-projection")
        }
      })
    })
  )
)

const interruptedReview = Review.layer(
  Layer.mergeAll(interruptedProjection, OpenItemsLive, LatestByItemLive, CurrentAnswersLive, QuestionsDueLive).pipe(
    Layer.provide(VerdictRowsMemory)
  )
).pipe(Layer.provide(Domain.InMemory))

const hold = Effect.fnUntraced(function* (io: Stdio.Stdio) {
  yield* Console.log("holding")
  const release = yield* io.stdin.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  if (!O.contains(release, "commit")) return yield* fixtureDefect("Missing commit signal")
}, Effect.orDie)

const intercept =
  (checkpoint: Effect.Effect<void>, fragment: string): Statement.Transformer =>
  (statement) =>
    Str.includes(fragment)(statement.compile()[0]) ? Effect.as(checkpoint, statement) : Effect.succeed(statement)

const interruptTransaction = Effect.fn("test.interruptTransaction")(function* <A, E, R>(
  operation: Effect.Effect<A, E, R>,
  phase: string,
  statement: string
) {
  if (Str.startsWith("during-")(phase)) {
    yield* Effect.provideService(operation, Statement.CurrentTransformer, intercept(pause(phase), statement))
    return yield* fixtureDefect(`Missed checkpoint ${phase}`)
  }
  yield* operation
  return yield* pause(phase)
})

const isLock = S.is(S.Literals(["hold-lock", "before-lock", "after-lock"]))
const isCompeting = S.is(S.Literals(["hold-lock", "hold-withdraw"]))
const isCommitted = S.is(S.Literals(["after-commit", "after-lock", "during-projection"]))
const isImport = S.is(S.Literals(["during-import", "after-import"]))
const isSeal = S.is(S.Literals(["during-seal", "after-seal", "hold-seal"]))
const isWrite = S.is(
  S.Literals([
    "hold-lock",
    "hold-withdraw",
    "before-lock",
    "before-commit",
    "after-commit",
    "after-lock",
    "during-projection"
  ])
)

const write = Effect.fn("test.write")(function* (
  mode: string,
  sql: SqlClient.SqlClient,
  input: Effect.Success<typeof frozen>
) {
  const competing = isCompeting(mode)
  const committed = isCommitted(mode)
  const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const send = isLock(mode)
    ? writer.send("lock", LockBatch.make({ batchId: "A", lockedAt: 300 }))
    : writer.send("withdraw", action)
  const io = yield* Stdio.Stdio
  const checkpoint = competing ? hold(io) : pause(mode)
  const result = yield* committed
    ? send
    : Effect.provideService(
        send,
        Statement.CurrentTransformer,
        intercept(checkpoint, "FROM review_actions JOIN review_writer")
      )
  if (result._tag !== "Accepted") return yield* fixtureDefect("Expected an accepted action")
  if (mode === "during-projection") {
    return yield* replayVerdictJournal(input).pipe(
      Effect.andThen(Effect.never),
      Effect.provideService(SqlClient.SqlClient, sql)
    )
  }
  if (committed) return yield* pause(mode)
})

const rejectEmptyBatch = Effect.fn("test.rejectEmptyBatch")(function* (
  sql: SqlClient.SqlClient,
  input: Effect.Success<typeof frozen>
) {
  const writer = yield* openVerdictWriter(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
  const denied = yield* writer.send("empty", LockBatch.make({ batchId: "B", lockedAt: 300 }))
  if (denied._tag !== "Rejected" || denied.error._tag !== "BatchEmpty")
    return yield* fixtureDefect("Expected an empty batch")
  return yield* pause("after-rejection")
})

const run = Effect.gen(function* () {
  const mode = process.argv[2]
  const sql = yield* make({ filename: "synthetic.sqlite" })
  if (isImport(mode)) {
    const source = yield* twoRows
    const resume = resumeVerdictImport({ ...source, limit: 1 }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
    return yield* interruptTransaction(resume, mode, "UPDATE review_import SET committed")
  }
  const input = yield* frozen
  if (isSeal(mode)) {
    const seal = sealVerdictJournal(input).pipe(Effect.provideService(SqlClient.SqlClient, sql))
    const statement = "FROM review_actions ORDER BY attempt"
    if (mode === "hold-seal") {
      const io = yield* Stdio.Stdio
      return yield* Effect.provideService(seal, Statement.CurrentTransformer, intercept(hold(io), statement))
    }
    return yield* interruptTransaction(seal, mode, statement)
  }
  if (mode === "after-rejection") return yield* rejectEmptyBatch(sql, input)
  if (!isWrite(mode)) return yield* fixtureDefect("Missing checkpoint")
  return yield* write(mode, sql, input)
})

await Effect.runPromise(
  run.pipe(Effect.scoped, Effect.provide([Reactivity.layer, Digest.layerWebCrypto, NodeStdio.layer, interruptedReview]))
)
