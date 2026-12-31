import * as A from "effect/Array"
import * as Bytes from "effect/Bytes"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Ref from "effect/Ref"
import * as R from "effect/Result"
import * as S from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as SqlClient from "effect/sql/SqlClient"

import { Line } from "@beep/jsonl/Line"
import {
  BatchAlreadyLocked,
  BatchEmpty,
  LockBatch,
  RecordVerdict,
  ReviewBatch,
  ReviewBatchEvent,
  ReviewMemory,
  RevisionExhausted
} from "@beep/review-domain"

import { encodeLegacyVerdict } from "./LegacyVerdict.adapter.ts"
import { VerdictSegment } from "./VerdictImport.host.ts"
import { awaitJudgment, replayVerdictImport } from "./VerdictJournal.host.ts"

const Command = S.Union([LockBatch, RecordVerdict])
const sameEvent = S.toEquivalence(ReviewBatchEvent)
const Action = S.NonEmptyString.check(S.isTrimmed())
const CommandJson = S.fromJsonString(S.Struct({ action: Action, command: Command }))
const encodeCommand = S.encodeEffect(CommandJson)
const decodeCommand = S.decodeUnknownOption(CommandJson)
const Count = VerdictSegment.fields.expectedVersion
const Positive = VerdictSegment.fields.ordinal
const Outcome = S.TaggedUnion({
  Accepted: { position: Positive, version: Positive, event: ReviewBatchEvent },
  Rejected: { error: S.Union([BatchAlreadyLocked, BatchEmpty, RevisionExhausted]) }
})
const OutcomeJson = S.fromJsonString(Outcome)
const encodeOutcome = S.encodeEffect(OutcomeJson)
const decodeOutcome = S.decodeUnknownOption(OutcomeJson)
const Head = S.Struct({ owner: S.NonEmptyString, attempts: Count, position: Count })
const isHead = S.is(Head)
const isAction = S.is(Action)

/** The writer could not validate a request, recover the journal or complete a write.
 *
 * **Example** (Identify an expired writer)
 *
 * ```ts
 * import { VerdictWriterError } from "@beep/review-host"
 *
 * const expired = VerdictWriterError.make({reason:"Fenced"})
 * ```
 *
 * @category errors
 */
export class VerdictWriterError extends S.TaggedError<VerdictWriterError, { readonly brand: unique symbol }>()(
  "VerdictWriterError",
  { reason: S.Literals(["Fenced", "Damaged", "ActionChanged", "EventMismatch", "NestedTransaction", "InvalidAction"]) }
) {}
const damaged = () => VerdictWriterError.make({ reason: "Damaged" })
const fenced = () => VerdictWriterError.make({ reason: "Fenced" })

const outside = Effect.fn("ReviewHost.outside")(function* (sql: SqlClient.SqlClient) {
  const outer = yield* Effect.serviceOption(sql.transactionService)
  if (O.isSome(outer)) return yield* VerdictWriterError.make({ reason: "NestedTransaction" })
})

const verifyFormat = Effect.fn("ReviewHost.verifyFormat")(function* (sql: SqlClient.SqlClient) {
  const format = yield* sql`SELECT version FROM review_writer_format CROSS JOIN review_import
 WHERE id=1 AND committed=total LIMIT 2`
  if (format.length !== 1 || format[0]?.version !== 1) return yield* damaged()
})

const inspectWriter = Effect.fn("ReviewHost.inspectWriter")(function* (sql: SqlClient.SqlClient, reading: boolean) {
  const tables = yield* sql`SELECT name FROM sqlite_schema WHERE type='table'
    AND name IN ('review_writer','review_actions','review_writer_format')`
  const versioned = A.some(tables, (row) => row.name === "review_writer_format")
  const initialized = tables.length === (versioned ? 3 : 2)
  // hazard: Recreating a missing head can silently undo a seal when there are no action rows.
  if (!initialized && (reading || tables.length !== 0)) return yield* damaged()
  if (versioned) yield* verifyFormat(sql)
  return { initialized, versioned }
})

const ensureWriter = Effect.fn("ReviewHost.ensureWriter")(function* (sql: SqlClient.SqlClient, reading: boolean) {
  const { initialized, versioned } = yield* inspectWriter(sql, reading)
  if (reading) return
  if (initialized) yield* readHead(sql)
  else {
    yield* sql`CREATE TABLE review_writer (
 id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,attempts INTEGER NOT NULL,position INTEGER NOT NULL, sealed INTEGER NOT NULL CHECK(sealed IN (0,1))) STRICT`
    yield* sql`CREATE TABLE review_actions (
 attempt INTEGER PRIMARY KEY,action TEXT NOT NULL UNIQUE,request TEXT NOT NULL,outcome TEXT NOT NULL) STRICT`
  }
  if (!versioned) {
    yield* sql`CREATE TABLE review_writer_format (version INTEGER PRIMARY KEY CHECK(version=1)) STRICT`
    yield* sql`INSERT INTO review_writer_format VALUES(1)`
  }
})

const claim = Effect.fn("ReviewHost.claim")(function* (sql: SqlClient.SqlClient, total: number, seal: boolean) {
  const [head] = yield* sql`INSERT INTO review_writer VALUES(1,hex(randomblob(16)),0,${total},${seal ? 1 : 0})
 ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,sealed=excluded.sealed
 WHERE review_writer.sealed=0 OR excluded.sealed=1 RETURNING owner,attempts,position`
  if (head === undefined) return yield* fenced()
  if (!isHead(head)) return yield* damaged()
  const confirmed = yield* sql`SELECT id FROM review_writer WHERE id=1 AND owner=${head.owner}
 AND attempts=${head.attempts} AND position=${head.position} AND sealed=${seal ? 1 : 0}`
  if (confirmed.length !== 1) return yield* damaged()
  return head
})

const readCommand = Effect.fn("ReviewHost.readCommand")(function* (action: string, request: unknown) {
  const command = decodeCommand(request)
  if (O.isNone(command) || command.value.action !== action) return yield* damaged()
  if ((yield* encodeCommand(command.value)) !== request) return yield* damaged()
  return command.value.command
})

const readOutcome = Effect.fn("ReviewHost.readOutcome")(function* (encoded: unknown) {
  const outcome = decodeOutcome(encoded)
  if (O.isNone(outcome)) return yield* damaged()
  return outcome
})

const replayAction = Effect.fn("ReviewHost.replayAction")(function* (
  row: { readonly [key: string]: unknown },
  attempt: number,
  position: number
) {
  if (row.attempt !== attempt || !isAction(row.action)) return yield* damaged()
  const command = yield* readCommand(row.action, row.request)
  const outcome = yield* decide(command, position + 1)
  if ((yield* encodeOutcome(outcome)) !== row.outcome) return yield* damaged()
  return outcome
})

const readHead = Effect.fn("ReviewHost.readHead")(function* (sql: SqlClient.SqlClient) {
  const [head] = yield* sql`SELECT owner,attempts,position FROM review_writer WHERE id=1`
  if (!isHead(head)) return yield* damaged()
  return head
})

const replayActions = Effect.fn("ReviewHost.replayActions")(function* (
  rows: ReadonlyArray<{ readonly [key: string]: unknown }>,
  prefix: number,
  reading: boolean
) {
  const events = A.empty<typeof ReviewBatchEvent.Type>()
  for (const [index, row] of rows.entries()) {
    const outcome = yield* replayAction(row, index + 1, prefix + events.length)
    if (outcome._tag === "Rejected") continue
    events.push(outcome.event)
    if (reading && outcome.event._tag === "VerdictRecorded")
      yield* awaitJudgment(outcome.event.judgment.batchId, outcome.version)
  }
  return events
})

const restore = Effect.fn("ReviewHost.restore")(function* (
  sql: SqlClient.SqlClient,
  input: { readonly source: unknown; readonly bytes: Uint8Array },
  mode: "Read" | "Open" | "Seal"
) {
  const imported = yield* replayVerdictImport({ ...input, rebuildProjection: mode === "Read" })
  yield* ensureWriter(sql, mode === "Read")
  const head = yield* mode === "Read" ? readHead(sql) : claim(sql, imported.length, mode === "Seal")
  const rows = yield* sql`SELECT attempt,action,request,outcome FROM review_actions ORDER BY attempt`
  if (rows.length !== head.attempts) return yield* damaged()
  const events = yield* replayActions(rows, imported.length, mode === "Read")
  if (imported.length + events.length !== head.position) return yield* damaged()
  return { head, imported, events }
})

const decide = Effect.fn("ReviewHost.decide")(function* (command: typeof Command.Type, position: number) {
  const client = yield* ReviewBatch
  const result = yield* Effect.result(client.send(command))
  if (R.isFailure(result)) return Outcome.cases.Rejected.make({ error: result.failure })
  const { events, version } = result.success
  if (events.length !== 1) return yield* damaged()
  return Outcome.cases.Accepted.make({ position, event: A.getUnsafe(events, 0), version })
})

const submit = Effect.fn("ReviewHost.submit")(function* (
  sql: SqlClient.SqlClient,
  owner: string,
  action: string,
  request: string
) {
  yield* verifyFormat(sql)
  const [head] = yield* sql`SELECT owner,attempts,position FROM review_writer WHERE id=1 AND sealed=0`
  if (!isHead(head) || head.owner !== owner) return yield* fenced()
  const [saved] = yield* sql`SELECT request,outcome FROM review_actions WHERE action=${action}`
  if (saved !== undefined) {
    if (saved.request !== request) return O.none<typeof Outcome.Type>()
    return yield* readOutcome(saved.outcome)
  }
  const command = yield* readCommand(action, request)
  const result = yield* decide(command, head.position + 1)
  const encoded = yield* encodeOutcome(result)
  const position = result._tag === "Accepted" ? result.position : head.position
  const attempt = head.attempts + 1
  yield* sql`INSERT INTO review_actions VALUES(${attempt},${action},${request},${encoded})`
  yield* sql`UPDATE review_writer SET attempts=${attempt},position=${position} WHERE owner=${owner}`
  const [check] = yield* sql`SELECT request,outcome FROM review_actions JOIN review_writer ON attempts=attempt
 WHERE owner=${owner} AND position=${position} AND attempt=${attempt} AND action=${action}`
  if (check?.request !== request || check.outcome !== encoded) return yield* damaged()
  return yield* readOutcome(encoded)
})

/** Take ownership of a complete local journal and recover its Alchemy model.
 *
 * **Details**
 *
 * Opening a successor fences the previous writer. The returned send operation
 * commits one action and its outcome together. Reuse the same ID after a lost
 * reply. Pass the expected event as the third argument to send when a caller
 * has already selected the exact row to append. A different accepted event
 * fails with EventMismatch before commit, including on retry. Reopen after a
 * mismatch or storage fault to rebuild the in-memory model from the journal.
 *
 * **Example** (Open a synthetic journal)
 *
 * ```ts
 * import { openVerdictWriter } from "@beep/review-host"
 *
 * const open = (source: unknown, bytes: Uint8Array) => openVerdictWriter({source, bytes})
 * ```
 *
 * @category migration
 */
export const openVerdictWriter = Effect.fn("ReviewHost.openVerdictWriter")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
}) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms()
  yield* outside(sql)
  const model = yield* Layer.build(Layer.fresh(ReviewMemory))
  const { head } = yield* sql.withTransaction(Effect.provide(restore(sql, input, "Open"), model))
  const active = yield* Ref.make(true)
  const permit = yield* Semaphore.make(1)
  const close = Ref.set(active, false)
  yield* Effect.addFinalizer(() => permit.withPermits(1)(close))
  const send = Effect.fn("ReviewHost.send")(function* (
    action: string,
    command: typeof Command.Type,
    expected?: typeof ReviewBatchEvent.Type
  ) {
    if (!isAction(action)) return yield* VerdictWriterError.make({ reason: "InvalidAction" })
    yield* outside(sql)
    const request = yield* encodeCommand({ action, command })
    return yield* permit.withPermits(1)(
      Effect.gen(function* () {
        const ready = yield* Ref.get(active)
        if (!ready) return yield* fenced()
        const outcome = yield* sql
          .withTransaction(
            Effect.provide(submit(sql, head.owner, action, request), model).pipe(
              Effect.tap((result) =>
                expected !== undefined &&
                O.isSome(result) &&
                result.value._tag === "Accepted" &&
                !sameEvent(result.value.event, expected)
                  ? Effect.fail(VerdictWriterError.make({ reason: "EventMismatch" }))
                  : Effect.void
              )
            )
          )
          .pipe(Effect.onError(() => close))
        if (O.isNone(outcome)) return yield* VerdictWriterError.make({ reason: "ActionChanged" })
        return outcome.value
      })
    )
  })
  return { send }
})

const exportBytes = Effect.fn("ReviewHost.exportBytes")(function* (
  bytes: Uint8Array,
  events: ReadonlyArray<typeof ReviewBatchEvent.Type>
) {
  const suffix = yield* Effect.forEach(events, encodeLegacyVerdict, { concurrency: 1 })
  return Bytes.concat([bytes, new TextEncoder().encode(Line.frame(suffix))])
})

type ExportInput = {
  readonly source: unknown
  readonly bytes: Uint8Array
}

const exportJournal = Effect.fn("ReviewHost.exportJournal")(function* (input: ExportInput, mode: "Read" | "Seal") {
  const bytes = new Uint8Array(input.bytes)
  const sql = (yield* SqlClient.SqlClient).withoutTransforms()
  yield* outside(sql)
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const model = yield* Layer.build(Layer.fresh(ReviewMemory))
      return yield* sql.withTransaction(
        Effect.gen(function* () {
          const { head, events } = yield* Effect.provide(restore(sql, { source: input.source, bytes }, mode), model)
          const [row] = yield* sql`SELECT sealed FROM review_writer WHERE id=1`
          if (mode === "Read" && row?.sealed === 0) return O.none()
          if (row?.sealed !== 1) return yield* damaged()
          const output = yield* exportBytes(bytes, events)
          return O.some({ position: head.position, bytes: output })
        })
      )
    })
  )
})

/** Recover the verified rollback bytes and last accepted position without changing ownership.
 *
 * **Details**
 *
 * An active journal returns `None`. Missing or inconsistent history fails the read.
 * The seal and the replayed actions come from one SQLite transaction.
 *
 * **Example** (Check a frozen source after a lost seal reply)
 *
 * ```ts
 * import { readSealedVerdictExport } from "@beep/review-host"
 * import * as Effect from "effect/Effect"
 *
 * const inspect = (source: unknown, bytes: Uint8Array) => readSealedVerdictExport({ source, bytes })
 * console.log(Effect.isEffect(inspect({}, new Uint8Array()))) // true
 * ```
 *
 * @category migration
 */
export const readSealedVerdictExport = (input: ExportInput) => exportJournal(input, "Read")

/** Seal the journal and return the frozen prefix followed by every accepted write in commit order.
 *
 * **Gotchas**
 *
 * A successful seal permanently fences writers on this journal. Repeat the export after a lost
 * reply. Start a fresh journal from the updated legacy file if migrating again.
 *
 * **Example** (Prepare an old-reader rollback)
 *
 * ```ts
 * import { sealVerdictJournal } from "@beep/review-host"
 *
 * const rollback = (source: unknown, bytes: Uint8Array) => sealVerdictJournal({ source, bytes })
 * ```
 *
 * @category migration
 */
export const sealVerdictJournal = Effect.fn("ReviewHost.sealVerdictJournal")(function* (input: ExportInput) {
  const sealed = yield* exportJournal(input, "Seal")
  if (O.isNone(sealed)) return yield* damaged()
  return sealed.value.bytes
})

/** Rebuild the committed log in a fresh model without acquiring the writer.
 *
 * **Example** (Load a snapshot for an offline comparison)
 *
 * ```ts
 * import { replayVerdictJournal } from "@beep/review-host/VerdictWriter.host"
 *
 * const replay = (source: unknown, bytes: Uint8Array) => replayVerdictJournal({source, bytes})
 * ```
 *
 * @category migration
 */
export const replayVerdictJournal = Effect.fn("ReviewHost.replayVerdictJournal")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
}) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms()
  yield* outside(sql)
  const { imported, events } = yield* sql.withTransaction(restore(sql, input, "Read"))
  return A.appendAll(imported, events)
})
