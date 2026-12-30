import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as TestClock from "effect/testing/TestClock"

import { ReviewItem, VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"
import { Judgment, LockBatch, RecordVerdict } from "@beep/review-domain"
import { openVerdictWriter, readVerdictSnapshot, resumeVerdictImport, sealVerdictJournal } from "@beep/review-host"

const itemId = "kg-answer:1"
const item = ReviewItem.cases["kg-answer"].make({ itemId, text: "Synthetic answer", sourceRefs: [] })
const note = O.some("café\nsecond line")
const original = new TextEncoder().encode(
  '\uFEFF{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":300}\r\n'
)

const snapshot = Effect.fn("test.snapshot")(function* (bytes: Uint8Array) {
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  return { source: { identity: "synthetic", size: bytes.length, sha256 }, bytes }
})

const exportHistory = Effect.gen(function* () {
  const input = yield* snapshot(original)
  yield* resumeVerdictImport({ ...input, limit: 1 })
  const writer = yield* openVerdictWriter(input)
  const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
  yield* writer.send("lock", lock)
  const duplicate = yield* writer.send("duplicate", lock)
  expect(duplicate).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchAlreadyLocked" } })
  const judgment = Judgment.make({ itemId, batchId: "B", verdict: "withdrawn", recordedAt: 300, note })
  const command = RecordVerdict.make({ judgment })
  yield* writer.send("withdraw", command)
  yield* writer.send("withdraw", command)
  const before = yield* readVerdictSnapshot({ ...input, items: [{ itemId, kind: "kg-answer" }] })
  expect(before.open).toEqual([{ itemId, kind: "kg-answer" }])
  return yield* sealVerdictJournal(input)
})

const reimport = Effect.fn("test.reimport")(function* (bytes: Uint8Array) {
  const input = yield* snapshot(bytes)
  const progress = yield* resumeVerdictImport({ ...input, limit: 4 })
  expect(progress).toEqual({ committed: 4, total: 4 })
  const writer = yield* openVerdictWriter(input)
  const after = yield* readVerdictSnapshot({ ...input, items: [{ itemId, kind: "kg-answer" }] })
  expect(after.open).toEqual([])
  expect(HashMap.get(after.latest, itemId)).toMatchObject(
    O.some({ revision: 2, judgment: { batchId: "B", recordedAt: 500, verdict: "right" } })
  )
  const submit = (batchId: string) =>
    RecordVerdict.make({
      judgment: Judgment.make({ itemId, batchId, verdict: "wrong", recordedAt: 600, note: O.none() })
    })
  const locked = yield* writer.send("locked", submit("A"))
  expect(locked).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchAlreadyLocked", lockedAt: 400 } })
  const next = yield* writer.send("resume", submit("B"))
  expect(next).toMatchObject({ _tag: "Accepted", position: 5, event: { revision: 3 } })
  return yield* sealVerdictJournal(input)
})

const legacy = (dataDirectory: string) =>
  ReviewQueueLive.pipe(
    Layer.provide(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
    Layer.build,
    Effect.map(Context.get(ReviewQueue))
  )

const appendLegacy = Effect.fn("test.appendLegacy")(function* (dir: string) {
  const queue = yield* legacy(dir)
  const rows = yield* queue.readLog
  const first = VerdictRow.make({
    itemId,
    batchId: "A",
    verdict: "right",
    revision: 7,
    recordedAt: DateTime.makeUnsafe(300)
  })
  const locked = VerdictRow.make({ ...first, revision: 8, lockedAt: O.some(DateTime.makeUnsafe(400)) })
  const withdrawal = VerdictRow.make({
    itemId,
    batchId: "B",
    verdict: "withdrawn",
    revision: 1,
    recordedAt: DateTime.makeUnsafe(300),
    note
  })
  expect(rows).toStrictEqual([first, locked, withdrawal])
  const open = yield* queue.openItems([item])
  expect(open).toEqual([item])
  yield* TestClock.setTime(500)
  const next = (batchId: string) => queue.recordVerdict(RecordVerdictInput.make({ itemId, batchId, verdict: "right" }))
  const refused = yield* Effect.flip(next("A"))
  expect(refused).toMatchObject({ _tag: "VerdictBatchLockedError", lockedAt: DateTime.makeUnsafe(400) })
  const accepted = yield* next("B")
  expect(accepted).toStrictEqual(
    VerdictRow.make({ itemId, batchId: "B", verdict: "right", revision: 2, recordedAt: DateTime.makeUnsafe(500) })
  )

  return [...rows, accepted]
})

const readLegacy = Effect.fn("test.readLegacy")(function* (dir: string, expected: ReadonlyArray<VerdictRow>) {
  const reopened = yield* legacy(dir)
  const saved = yield* reopened.readLog
  expect(saved).toStrictEqual(expected)
  const remaining = yield* reopened.openItems([item])
  expect(remaining).toEqual([])

  return saved
})

const journal = (filename: string) =>
  Effect.provideServiceEffect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const driver = yield* P.isUndefined(process.versions.bun)
        ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
        : Effect.promise(() => import("@beep/sqlite"))
      return yield* driver.make({ filename })
    })
  )

it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))("Review rollback", (it) => {
  it.effect("matches the file queue at every prefix of an interleaved history", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const drawing = ReviewItem.cases.drawing.make({ itemId: "drawing:2", text: "Synthetic drawing", sourceRefs: [] })
      const unseen = ReviewItem.cases.classification.make({
        itemId: "classification:3",
        text: "Unseen",
        sourceRefs: []
      })
      const candidates = [drawing, unseen, item]
      const candidate = ({ itemId, kind }: ReviewItem) => ({ itemId, kind })
      const items = A.map(candidates, candidate)
      const lines = [
        '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":300}',
        '{"itemId":"drawing:2","batchId":"B","verdict":"wrong","revision":1,"recordedAt":500}',
        '{"itemId":"kg-answer:1","batchId":"B","verdict":"withdrawn","revision":1,"recordedAt":300}',
        '{"itemId":"kg-answer:1","batchId":"A","verdict":"wrong","revision":8,"recordedAt":200}',
        '{"itemId":"drawing:2","batchId":"A","verdict":"partly","revision":1,"recordedAt":500}',
        '{"itemId":"drawing:2","batchId":"B","verdict":"right","revision":2,"recordedAt":600}'
      ]
      yield* Effect.forEach(
        [[], [0], [0, 1], [2, 1], [2, 1], [2, 4], [2, 5]],
        Effect.fn(
          function* (latestIndices: ReadonlyArray<number>, length: number) {
            const dir = yield* fs.makeTempDirectoryScoped()
            const bytes = new TextEncoder().encode(
              A.join(
                A.map(A.take(lines, length), (line) => `${line}\n`),
                ""
              )
            )
            yield* fs.writeFile(path.join(dir, "verdicts.jsonl"), bytes)
            const queue = yield* legacy(dir)
            const rows = yield* queue.readLog
            const open = yield* queue.openItems(candidates)
            expect(rows).toHaveLength(length)
            const input = yield* snapshot(bytes)
            yield* resumeVerdictImport({ ...input, limit: lines.length })
            yield* openVerdictWriter(input)
            const result = yield* readVerdictSnapshot({ ...input, items })
            expect(result.open).toEqual(A.map(open, candidate))
            const events = A.map(rows, (row) => ({
              _tag: "VerdictRecorded",
              revision: row.revision,
              judgment: {
                itemId: row.itemId,
                batchId: row.batchId,
                verdict: row.verdict,
                recordedAt: DateTime.toEpochMillis(row.recordedAt)
              }
            }))
            expect(result.log).toMatchObject(events)
            expect(HashMap.size(result.latest)).toBe(latestIndices.length)
            for (const index of latestIndices) {
              const { judgment, revision } = A.getUnsafe(events, index)
              expect(HashMap.get(result.latest, judgment.itemId)).toMatchObject(O.some({ judgment, revision }))
            }
            const exported = yield* sealVerdictJournal(input)
            expect(exported).toEqual(bytes)
          },
          journal(":memory:"),
          Effect.scoped
        ),
        { concurrency: 1, discard: true }
      )
    })
  )

  it.effect("leaves the file queue usable when a partial import cannot become the writer", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const file = path.join(dir, "verdicts.jsonl")
      const interrupted = path.join(dir, "interrupted.sqlite")
      const output = yield* exportHistory.pipe(journal(path.join(dir, "source.sqlite")), Effect.scoped)
      yield* fs.writeFile(file, output)
      const input = yield* snapshot(output)
      const partial = yield* resumeVerdictImport({ ...input, limit: 2 }).pipe(journal(interrupted), Effect.scoped)
      expect(partial).toEqual({ committed: 2, total: 3 })
      const refused = yield* openVerdictWriter(input).pipe(Effect.flip, journal(interrupted), Effect.scoped)
      expect(refused).toMatchObject({ _tag: "VerdictImportMismatch", reason: "CheckpointChanged", ordinal: 3 })
      const readBytes = Effect.map(fs.readFile(file), (data) => new Uint8Array(data))
      const untouched = yield* readBytes
      expect(untouched).toEqual(output)
      const expected = yield* Effect.scoped(appendLegacy(dir))
      const updated = yield* readBytes
      const replacement = yield* snapshot(updated)
      const changed = yield* resumeVerdictImport({ ...replacement, limit: 4 }).pipe(
        Effect.flip,
        journal(interrupted),
        Effect.scoped
      )
      expect(changed).toMatchObject({ _tag: "VerdictImportMismatch", reason: "CheckpointChanged" })
      yield* Effect.scoped(readLegacy(dir, expected))
      const restored = yield* readBytes
      expect(restored).toEqual(updated)
    })
  )

  it.effect("reopens the sealed SQLite export in the original file queue and resumes numbering", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const sealed = path.join(dir, "synthetic.sqlite")
      const output = yield* exportHistory.pipe(journal(sealed), Effect.scoped)
      expect(output.slice(0, original.length)).toEqual(original)
      const file = path.join(dir, "verdicts.jsonl")
      yield* fs.writeFile(file, output)
      const expected = yield* Effect.scoped(appendLegacy(dir))
      const input = yield* snapshot(original)
      const restart = yield* openVerdictWriter(input).pipe(Effect.flip, journal(sealed), Effect.scoped)
      expect(restart).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
      const retry = yield* sealVerdictJournal(input).pipe(journal(sealed), Effect.scoped)
      expect(retry).toEqual(output)
      const saved = yield* Effect.scoped(readLegacy(dir, expected))
      const bytes = yield* Effect.map(fs.readFile(file), (data) => new Uint8Array(data))
      expect(bytes.slice(0, output.length)).toEqual(output)
      const second = yield* reimport(bytes).pipe(journal(path.join(dir, "reimport.sqlite")), Effect.scoped)
      expect(second.slice(0, bytes.length)).toEqual(bytes)
      const destination = yield* fs.makeTempDirectoryScoped()
      yield* fs.writeFile(path.join(destination, "verdicts.jsonl"), second)
      const finalQueue = yield* legacy(destination)
      const finalRows = yield* finalQueue.readLog
      expect(finalRows).toStrictEqual([
        ...saved,
        VerdictRow.make({
          itemId,
          batchId: "B",
          verdict: "wrong",
          revision: 3,
          recordedAt: DateTime.makeUnsafe(600)
        })
      ])
    })
  )
})
