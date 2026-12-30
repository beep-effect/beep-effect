import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"

import { streamOf } from "@alchemy.run/domain/Aggregate"

import { ReviewBatch, ReviewMemory } from "@beep/review-domain"
import { ReplayApi } from "@beep/review-domain/Replay.api"

import { VerdictImportMismatch, VerdictSegment, importVerdictSegment } from "./VerdictImport.host.ts"
import { prepareVerdictSegments } from "./VerdictPlan.host.ts"

const Source = VerdictSegment.fields.source
const decodeSource = S.decodeUnknownEffect(Source)
const decodeLimit = S.decodeUnknownEffect(VerdictSegment.fields.ordinal)
const encodeSource = S.encodeEffect(S.fromJsonString(Source))
const encodeSegment = S.encodeEffect(S.fromJsonString(VerdictSegment))
const mismatch = (ordinal: number) => VerdictImportMismatch.make({ ordinal, reason: "CheckpointChanged" })

/** Deliver queued projections before checking a receipt on a manually driven replay platform.
 * @category services
 */
export const ReplayDrain = Context.Reference<Effect.Effect<void>>("@beep/review-host/VerdictJournal/ReplayDrain", {
  defaultValue: () => Effect.void
})

/** Preserve append order across independent batch streams during a projection rebuild.
 *
 * **Example** (Await the first judgment)
 *
 * ```ts
 * import { awaitJudgment } from "@beep/review-host/VerdictJournal.host"
 *
 * const applied = awaitJudgment("batch", 1)
 * ```
 *
 * @category migration
 */
export const awaitJudgment = Effect.fn("ReviewHost.awaitJudgment")(function* (batchId: string, version: number) {
  const api = yield* ReplayApi.clientInProcess
  const stream = streamOf(ReviewBatch.ref(batchId))
  const drain = yield* ReplayDrain
  yield* drain.pipe(
    Effect.andThen(api.OpenItems({ items: [] }, { atLeast: { stream, version } })),
    Effect.timeout("5 seconds")
  )
})

const Fact = S.Struct({ position: VerdictSegment.fields.ordinal, action: S.String, segment: S.String })
const matches = (row: unknown, expected: typeof Fact.Type) => isFact(row) && sameFact(row, expected)
const isFact = S.is(Fact)
const sameFact = S.toEquivalence(Fact)

const initialize = Effect.fn("ReviewHost.initialize")(function* (
  sql: SqlClient.SqlClient,
  source: string,
  total: number
) {
  const tables = yield* sql`SELECT name FROM sqlite_schema WHERE type='table' AND name IN
    ('review_import','review_history','review_writer','review_actions','review_writer_format')`
  if (tables.length > 0) {
    const checkpoints = A.filter(tables, (row) => row.name === "review_import" || row.name === "review_history")
    if (checkpoints.length !== 2) return yield* mismatch(1)
    return
  }
  yield* sql`CREATE TABLE review_import (
 id INTEGER PRIMARY KEY CHECK(id = 1), source TEXT NOT NULL, total INTEGER NOT NULL,
 committed INTEGER NOT NULL CHECK(committed BETWEEN 0 AND total)) STRICT`
  yield* sql`CREATE TABLE review_history (
 position INTEGER PRIMARY KEY CHECK(position > 0), action TEXT NOT NULL UNIQUE,
 segment TEXT NOT NULL) STRICT`
  yield* sql`INSERT INTO review_import (id,source,total,committed)
    VALUES (1,${source},${total},0)`
})

const checkpoint = Effect.fn("ReviewHost.checkpoint")(function* (
  sql: SqlClient.SqlClient,
  source: string,
  total: number
) {
  const rows = yield* sql`SELECT source, total, committed FROM review_import WHERE id = 1`
  const history = yield* sql`SELECT position, action, segment FROM review_history ORDER BY position`
  const [saved] = rows
  if (
    saved === undefined ||
    saved.source !== source ||
    saved.total !== total ||
    saved.committed !== history.length ||
    history.length > total
  ) {
    return yield* mismatch(1)
  }
  return history
})

const verifyPrefix = Effect.fn("ReviewHost.verifyPrefix")(function* (
  verified: ReadonlyArray<unknown>,
  expected: ReadonlyArray<typeof Fact.Type>
) {
  for (const fact of expected) if (!matches(verified[fact.position - 1], fact)) return yield* mismatch(fact.position)
  if (verified.length > expected.length) return yield* mismatch(expected.length + 1)
})

const commitPrefix = Effect.fn("ReviewHost.commitPrefix")(function* (
  sql: SqlClient.SqlClient,
  input: {
    readonly source: string
    readonly steps: ReadonlyArray<typeof VerdictSegment.Type>
    readonly bytes: Uint8Array
    readonly limit: number
  }
) {
  const { source, steps, bytes, limit } = input
  yield* initialize(sql, source, steps.length)
  const saved = yield* checkpoint(sql, source, steps.length)
  const prefix = A.take(steps, saved.length + limit)
  const expected = A.empty<typeof Fact.Type>()
  for (const step of prefix) {
    const { ordinal, offset, end } = step
    const action = `review-import:${ordinal}`
    const segment = yield* encodeSegment(step)
    const fact = { position: ordinal, action, segment }
    expected.push(fact)
    const prior = saved[ordinal - 1]
    if (prior !== undefined && !matches(prior, fact)) return yield* mismatch(ordinal)
    yield* importVerdictSegment(step, step, bytes.subarray(offset, end))
    if (prior === undefined)
      yield* sql`INSERT INTO review_history (position,action,segment) VALUES (${ordinal},${action},${segment})`
  }
  yield* sql`UPDATE review_import SET committed = ${prefix.length} WHERE id = 1`
  const verified = yield* checkpoint(sql, source, steps.length)
  yield* verifyPrefix(verified, expected)
  return { committed: prefix.length, total: steps.length }
})

/** Resume a frozen import into a dedicated local SQLite destination.
 *
 * **Details**
 *
 * Rebuild a private Review model from the verified prefix before appending
 * up to the requested number of new facts. The checkpoint and facts commit
 * together. A retry with a changed snapshot or an altered prefix fails.
 *
 * **Gotchas**
 *
 * Run with a writable SQLite client outside any surrounding transaction.
 * Keep the destination offline until all facts are present and reconciled.
 *
 * **Example** (Import the next hundred facts)
 *
 * ```ts
 * import { resumeVerdictImport } from "@beep/review-host"
 *
 * const resume = (source: unknown, bytes: Uint8Array) =>
 *   resumeVerdictImport({source, bytes, limit: 100})
 * ```
 *
 * @category migration
 */
export const resumeVerdictImport = Effect.fn("ReviewHost.resumeVerdictImport")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
  readonly limit: number
}) {
  const bytes = new Uint8Array(input.bytes)
  const source = yield* decodeSource(input.source)
  const limit = yield* decodeLimit(input.limit)
  const steps = yield* prepareVerdictSegments(source, bytes)
  const encoded = yield* encodeSource(source)
  const sql = (yield* SqlClient.SqlClient).withoutTransforms()
  const outer = yield* Effect.serviceOption(sql.transactionService)
  if (O.isSome(outer)) return yield* VerdictImportMismatch.make({ ordinal: 1, reason: "NestedTransaction" })
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const model = yield* Layer.build(Layer.fresh(ReviewMemory))
      return yield* sql.withTransaction(
        Effect.provide(commitPrefix(sql, { source: encoded, steps, bytes, limit }), model)
      )
    })
  )
})

/** Verify and replay a completed journal inside the caller's writer transaction.
 *
 * **Example** (Prepare recovery)
 *
 * ```ts
 * import { replayVerdictImport } from "@beep/review-host/VerdictJournal.host"
 *
 * const replay = (source: unknown, bytes: Uint8Array) => replayVerdictImport({ source, bytes })
 * ```
 *
 * @category migration
 */
export const replayVerdictImport = Effect.fn("ReviewHost.replayVerdictImport")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
  readonly rebuildProjection?: boolean
}) {
  const bytes = new Uint8Array(input.bytes)
  const source = yield* decodeSource(input.source)
  const steps = yield* prepareVerdictSegments(source, bytes)
  const encoded = yield* encodeSource(source)
  const sql = (yield* SqlClient.SqlClient).withoutTransforms()
  const saved = yield* checkpoint(sql, encoded, steps.length)
  if (saved.length !== steps.length) return yield* mismatch(saved.length + 1)
  for (const step of steps) {
    const { ordinal, offset, end } = step
    const segment = yield* encodeSegment(step)
    if (!matches(saved[ordinal - 1], { position: ordinal, action: `review-import:${ordinal}`, segment }))
      return yield* mismatch(ordinal)
    const receipt = yield* importVerdictSegment(step, step, bytes.subarray(offset, end))
    // hazard: Waiting only at the end lets independent batch streams reverse tied judgments.
    if (input.rebuildProjection === true && step.event._tag === "VerdictRecorded")
      yield* awaitJudgment(step.event.judgment.batchId, receipt.version)
  }
  return A.map(steps, (step) => step.event)
})
