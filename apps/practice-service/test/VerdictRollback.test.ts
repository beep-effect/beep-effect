import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Bytes from "effect/Bytes"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as TestClock from "effect/testing/TestClock"

import { ReviewItem, VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"
import { Judgment, LockBatch, RecordVerdict } from "@beep/review-domain"
import {
  openVerdictWriter,
  readSealedVerdictExport,
  readVerdictSnapshot,
  resumeVerdictImport,
  sealVerdictJournal
} from "@beep/review-host"

import { interruptReplacement } from "./support/InterruptReplacement.ts"
import { Checkpoint, inspectJournal, journal, releaseVerifiedHistory, snapshot } from "./support/VerdictJournal.ts"

const itemId = "kg-answer:1"
const item = ReviewItem.cases["kg-answer"].make({ itemId, text: "Synthetic answer", sourceRefs: [] })
const note = O.some("café\nsecond line")
const original = new TextEncoder().encode(
  '\uFEFF{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":300}\r\n'
)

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

const reconcileLegacy = Effect.fn("test.reconcileLegacy")(function* (dir: string) {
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
  return { queue, rows }
})

const appendLegacy = Effect.fn("test.appendLegacy")(function* (dir: string) {
  const { queue, rows } = yield* reconcileLegacy(dir)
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

const interleaved = [
  '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":300}',
  '{"itemId":"drawing:2","batchId":"B","verdict":"wrong","revision":1,"recordedAt":500}',
  '{"itemId":"kg-answer:1","batchId":"B","verdict":"withdrawn","revision":1,"recordedAt":300}',
  '{"itemId":"kg-answer:1","batchId":"A","verdict":"wrong","revision":8,"recordedAt":200}',
  '{"itemId":"drawing:2","batchId":"A","verdict":"partly","revision":1,"recordedAt":500,"note":"café\\nsecond line"}',
  '{"itemId":"drawing:2","batchId":"A","verdict":"partly","revision":2,"recordedAt":500,"note":"café\\nsecond line","lockedAt":550}',
  '{"itemId":"drawing:2","batchId":"B","verdict":"right","revision":2,"recordedAt":600}'
]

const prefixBytes = (lines: ReadonlyArray<string>, length: number) =>
  new TextEncoder().encode(
    A.join(
      A.map(A.take(lines, length), (line) => `${line}\n`),
      ""
    )
  )

const compareNextWrite = Effect.fn("test.compareNextWrite")(function* (
  bytes: Uint8Array,
  length: number,
  batchId: string,
  revision: number | "locked"
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped()
  const input = yield* snapshot(bytes)
  const verdict = "right"
  const filename = path.join(dir, "probe.sqlite")
  const first = yield* resumeVerdictImport({ ...input, limit: 1 }).pipe(journal(filename), Effect.scoped)
  expect(first).toEqual({ committed: length === 0 ? 0 : 1, total: length })
  const resume = resumeVerdictImport({ ...input, limit: length + 1 }).pipe(journal(filename), Effect.scoped)
  const complete = yield* resume
  expect(complete).toEqual({ committed: length, total: length })
  const retry = yield* resume
  expect(retry).toEqual(complete)
  const { receipt, exported } = yield* Effect.gen(function* () {
    const writer = yield* openVerdictWriter(input)
    const judgment = Judgment.make({ itemId, batchId, verdict, recordedAt: 500, note: O.none() })
    const receipt = yield* writer.send("probe", RecordVerdict.make({ judgment }))
    const exported = yield* sealVerdictJournal(input)
    return { receipt, exported }
  }).pipe(journal(filename), Effect.scoped)
  const sealed = yield* readSealedVerdictExport(input).pipe(inspectJournal(filename), Effect.scoped)
  const recovered = O.getOrThrow(sealed)
  expect(recovered.bytes).toEqual(exported)
  expect(recovered.bytes.slice(0, bytes.length)).toEqual(bytes)
  expect(recovered.position).toBe(revision === "locked" ? length : length + 1)
  yield* fs.writeFile(path.join(dir, "verdicts.jsonl"), bytes)
  const queue = yield* legacy(dir)
  const write = queue.recordVerdict(RecordVerdictInput.make({ itemId, batchId, verdict }))
  if (revision === "locked") {
    const denied = yield* Effect.flip(write)
    expect(denied).toMatchObject({ _tag: "VerdictBatchLockedError", lockedAt: DateTime.makeUnsafe(550) })
    expect(receipt).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchAlreadyLocked", lockedAt: 550 } })
    expect(exported).toEqual(bytes)
  } else {
    const accepted = yield* write
    expect(accepted.revision).toBe(revision)
    expect(receipt).toMatchObject({ _tag: "Accepted", event: { revision } })
  }
  const expected = yield* queue.readLog
  const restored = yield* fs.makeTempDirectoryScoped()
  yield* fs.writeFile(path.join(restored, "verdicts.jsonl"), recovered.bytes)
  const reopened = yield* legacy(restored)
  const actual = yield* reopened.readLog
  expect(actual).toStrictEqual(expected)
}, Effect.scoped)

it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))("Review rollback", (it) => {
  it.effect(
    "matches both writers and the reopened export at each prefix, including delayed and repeated judgments",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(500)
        const lines = [
          ...interleaved,
          '{"itemId":"kg-answer:1","batchId":"B","verdict":"right","revision":4,"recordedAt":150}',
          '{"itemId":"kg-answer:1","batchId":"B","verdict":"wrong","revision":1,"recordedAt":100}',
          A.getUnsafe(interleaved, 2),
          A.getUnsafe(interleaved, 2)
        ]
        const expected = [
          [1, 1],
          [8, 1],
          [8, 1],
          [8, 2],
          [9, 2],
          [9, 2],
          ["locked", 2],
          ["locked", 2],
          ["locked", 5],
          ["locked", 5],
          ["locked", 5],
          ["locked", 5]
        ] as const
        expect(expected).toHaveLength(lines.length + 1)
        for (const [length, [a, b]] of expected.entries()) {
          const bytes = prefixBytes(lines, length)
          yield* compareNextWrite(bytes, length, "A", a)
          yield* compareNextWrite(bytes, length, "B", b)
        }
      }),
    30000
  )

  it.effect("rebuilds the file queue from a cold journal at every prefix of an interleaved history", () =>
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
      yield* Effect.forEach(
        [[], [0], [0, 1], [2, 1], [2, 1], [2, 4], [2, 4], [2, 6]],
        Effect.fn(function* (latestIndices: ReadonlyArray<number>, length: number) {
          const dir = yield* fs.makeTempDirectoryScoped()
          const bytes = prefixBytes(interleaved, length)
          yield* fs.writeFile(path.join(dir, "verdicts.jsonl"), bytes)
          const queue = yield* legacy(dir)
          const rows = yield* queue.readLog
          const open = yield* queue.openItems(candidates)
          expect(rows).toHaveLength(length)
          const input = yield* snapshot(bytes)
          const filename = path.join(dir, "candidate.sqlite")
          const { exported, warm } = yield* Effect.gen(function* () {
            yield* resumeVerdictImport({ ...input, limit: interleaved.length })
            yield* openVerdictWriter(input)
            const warm = yield* readVerdictSnapshot({ ...input, items })
            const exported = yield* sealVerdictJournal(input)
            return { exported, warm }
          }).pipe(journal(filename), Effect.scoped)
          expect(exported).toEqual(bytes)
          const result = yield* readVerdictSnapshot({ ...input, items }).pipe(inspectJournal(filename), Effect.scoped)
          expect(result).toStrictEqual(warm)
          expect(result.open).toEqual(A.map(open, candidate))
          const events = A.map(rows, (row) => ({
            ...O.match(row.lockedAt, {
              onNone: () => ({ _tag: "VerdictRecorded" }),
              onSome: (time) => ({ _tag: "BatchLocked", lockedAt: DateTime.toEpochMillis(time) })
            }),
            revision: row.revision,
            judgment: {
              itemId: row.itemId,
              batchId: row.batchId,
              verdict: row.verdict,
              note: row.note,
              recordedAt: DateTime.toEpochMillis(row.recordedAt)
            }
          }))
          expect(result.log).toMatchObject(events)
          expect(HashMap.size(result.latest)).toBe(latestIndices.length)
          for (const index of latestIndices) {
            const { judgment, revision } = A.getUnsafe(events, index)
            expect(HashMap.get(result.latest, judgment.itemId)).toMatchObject(O.some({ judgment, revision }))
          }
          const batch = A.findFirst(result.batches, ({ batchId }) => batchId === "A")
          expect(O.flatMap(batch, ({ state }) => state.lockedAt)).toEqual(length >= 6 ? O.some(550) : O.none())
        }, Effect.scoped),
        { concurrency: 1, discard: true }
      )
    })
  )

  it.effect("fences an open file queue until the sealed journal replaces the frozen history", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const file = path.join(dir, "verdicts.jsonl")
      const claim = `${file}.lock`
      yield* fs.writeFile(file, original)
      const queue = yield* legacy(dir)
      const before = yield* queue.readLog
      expect(before).toMatchObject([{ revision: 7, verdict: "right" }])
      const append = queue.recordVerdict(RecordVerdictInput.make({ itemId, batchId: "A", verdict: "wrong" }))
      const refused = Effect.gen(function* () {
        const error = yield* Effect.flip(append)
        expect(error).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
      })
      yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
      const source = yield* fs.readFile(file)
      const input = yield* snapshot(new Uint8Array(source))
      yield* refused
      yield* Effect.gen(function* () {
        const progress = yield* resumeVerdictImport({ ...input, limit: 1 })
        expect(progress).toEqual({ committed: 1, total: 1 })
        const writer = yield* openVerdictWriter(input)
        const judgment = Judgment.make({ itemId, batchId: "A", verdict: "withdrawn", recordedAt: 400, note })
        const command = RecordVerdict.make({ judgment })
        const accepted = yield* writer.send("withdraw", command)
        expect(accepted).toMatchObject({ _tag: "Accepted", position: 2, event: { revision: 8 } })
        yield* refused
        const frozen = yield* fs.readFile(file)
        expect(new Uint8Array(frozen)).toEqual(original)
        const output = yield* sealVerdictJournal(input)
        expect(output.slice(0, original.length)).toEqual(original)
        const staging = path.join(dir, "sealed.jsonl")
        yield* fs.writeFile(staging, output, { flag: "wx" })
        yield* fs.rename(staging, file)
        yield* refused
        const restored = yield* queue.readLog
        expect(restored).toStrictEqual([
          ...before,
          VerdictRow.make({
            itemId,
            batchId: "A",
            verdict: "withdrawn",
            recordedAt: DateTime.makeUnsafe(400),
            revision: 8,
            note
          })
        ])
        yield* fs.remove(claim)
        yield* TestClock.setTime(500)
        const next = yield* append
        expect(next).toMatchObject({ revision: 9, verdict: "wrong" })
        const stale = yield* Effect.flip(writer.send("late", command))
        expect(stale).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
        yield* Effect.scoped(readLegacy(dir, [...restored, next]))
      }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped)
    })
  )

  for (const checkpoint of Checkpoint.literals) {
    const replaced = checkpoint === "after"
    it.effect(`fences both writers after killing the rollback process at the ${checkpoint} checkpoint`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped()
        const file = path.join(dir, "verdicts.jsonl")
        const staging = path.join(dir, "sealed.jsonl")
        const backup = path.join(dir, "frozen.jsonl")
        const claim = `${file}.lock`
        const database = journal(path.join(dir, "candidate.sqlite"))
        yield* fs.writeFile(file, original)
        yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
        yield* fs.copyFile(file, backup)
        const output = yield* exportHistory.pipe(database, Effect.scoped)
        yield* interruptReplacement(dir, checkpoint)

        const readBytes = (name: string) => Effect.map(fs.readFile(name), (bytes) => new Uint8Array(bytes))
        const frozen = yield* readBytes(backup)
        expect(frozen).toEqual(original)
        const input = yield* snapshot(frozen)
        const sealed = yield* readSealedVerdictExport(input).pipe(
          inspectJournal(path.join(dir, "candidate.sqlite")),
          Effect.scoped
        )
        const { bytes: recovered, position } = O.getOrThrow(sealed)
        expect(position).toBe(3)
        expect(recovered).toEqual(output)
        const fenced = yield* openVerdictWriter(input).pipe(Effect.flip, database, Effect.scoped)
        expect(fenced).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
        const queue = yield* legacy(dir)
        const refused = yield* Effect.flip(
          queue.recordVerdict(RecordVerdictInput.make({ itemId, batchId: "B", verdict: "right" }))
        )
        expect(refused).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
        const staged = yield* fs.exists(staging)
        expect(staged).toBe(!replaced)
        const current = yield* readBytes(file)
        expect(current).toEqual(replaced ? recovered : original)
        if (!replaced) {
          const candidate = yield* readBytes(staging)
          const complete = Bytes.Equivalence(candidate, recovered)
          expect(complete).toBe(checkpoint === "before")
          if (!complete) {
            expect(candidate).toEqual(recovered.slice(0, -1))
            yield* fs.rename(staging, path.join(dir, "torn.jsonl"))
            yield* fs.writeFile(staging, recovered, { flag: "wx" })
          }
          const checked = yield* readBytes(staging)
          expect(checked).toEqual(recovered)
          yield* fs.rename(staging, file)
        }
        yield* Effect.scoped(reconcileLegacy(dir))
        yield* releaseVerifiedHistory(dir, position)
        const saved = yield* Effect.scoped(appendLegacy(dir))
        yield* Effect.scoped(readLegacy(dir, saved))
        const retained = yield* readBytes(backup)
        expect(retained).toEqual(original)
      })
    )
  }

  it.effect("retains the claim on active, stale, incomplete, reordered or foreign rollback state", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const file = path.join(dir, "verdicts.jsonl")
      const claim = `${file}.lock`
      const database = journal(path.join(dir, "candidate.sqlite"))
      yield* fs.writeFile(path.join(dir, "frozen.jsonl"), original)
      yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
      const input = yield* snapshot(original)
      yield* resumeVerdictImport({ ...input, limit: 1 }).pipe(database, Effect.scoped)
      yield* openVerdictWriter(input).pipe(database, Effect.scoped)
      const refused = Effect.fn("test.refused")(function* (
        position: number,
        reason: string,
        owner = "synthetic handover"
      ) {
        const error = yield* Effect.flip(releaseVerifiedHistory(dir, position))
        expect(error).toBe(reason)
        const retained = yield* fs.readFileString(claim)
        expect(retained).toBe(owner)
      })
      yield* refused(1, "Active")
      const output = yield* exportHistory.pipe(database, Effect.scoped)
      yield* fs.writeFile(file, original)
      yield* refused(3, "History")
      const boundary = output.indexOf(10, original.length) + 1
      expect(boundary).toBeGreaterThan(original.length)
      yield* fs.writeFile(
        file,
        Bytes.concat([original, output.slice(boundary), output.slice(original.length, boundary)])
      )
      yield* refused(3, "History")
      yield* fs.writeFile(file, output)
      yield* refused(2, "Position")
      yield* fs.writeFileString(claim, "another writer")
      yield* refused(3, "Owner", "another writer")
      yield* fs.remove(claim)
      const missing = yield* Effect.flip(releaseVerifiedHistory(dir, 3))
      expect(missing).toMatchObject({ _tag: "PlatformError" })
      const untouched = yield* fs.readFile(file)
      expect(new Uint8Array(untouched)).toEqual(output)
    })
  )

  it.effect("refuses file append and reimport when a rollback copy loses the final line break", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const output = yield* exportHistory.pipe(journal(path.join(dir, "sealed.sqlite")), Effect.scoped)
      const torn = output.slice(0, -1)
      const file = path.join(dir, "verdicts.jsonl")
      yield* fs.writeFile(file, torn)
      const queue = yield* legacy(dir)
      const complete = yield* queue.readLog
      expect(complete).toHaveLength(2)
      const input = RecordVerdictInput.make({ itemId, batchId: "B", verdict: "right" })
      const refused = yield* Effect.flip(queue.recordVerdict(input))
      expect(refused).toMatchObject({ _tag: "VerdictLogError", operation: "append" })
      const frozen = yield* snapshot(torn)
      const failure = yield* resumeVerdictImport({ ...frozen, limit: 3 }).pipe(
        Effect.flip,
        journal(path.join(dir, "candidate.sqlite")),
        Effect.scoped
      )
      expect(failure).toMatchObject({ _tag: "VerdictImportMismatch", reason: "InvalidRange", ordinal: 3 })
      const preserved = yield* fs.readFile(file)
      expect(new Uint8Array(preserved)).toEqual(torn)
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
      const claim = `${file}.lock`
      yield* fs.writeFileString(claim, "synthetic import", { flag: "wx" })
      const source = yield* fs.readFile(file)
      const input = yield* snapshot(new Uint8Array(source))
      const partial = yield* resumeVerdictImport({ ...input, limit: 2 }).pipe(journal(interrupted), Effect.scoped)
      expect(partial).toEqual({ committed: 2, total: 3 })
      const refused = yield* openVerdictWriter(input).pipe(Effect.flip, journal(interrupted), Effect.scoped)
      expect(refused).toMatchObject({ _tag: "VerdictImportMismatch", reason: "CheckpointChanged", ordinal: 3 })
      const contender = yield* legacy(dir)
      const blocked = yield* Effect.flip(
        contender.recordVerdict(RecordVerdictInput.make({ itemId, batchId: "B", verdict: "right" }))
      )
      expect(blocked).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
      const readBytes = Effect.map(fs.readFile(file), (data) => new Uint8Array(data))
      const untouched = yield* readBytes
      expect(untouched).toEqual(output)
      yield* fs.remove(claim)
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
