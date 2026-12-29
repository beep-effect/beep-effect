import { expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Digest from "effect/crypto/Digest"
import * as TestClock from "effect/testing/TestClock"

import { VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { inspectVerdictSnapshot, prepareVerdictExport } from "@beep/law-practice-server/internal/VerdictSnapshot"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"
import { it } from "@beep/test-runner"

import { Platform, oneRun, temporaryDirectory } from "./ServerAdapters.fixture.ts"

const identity = "synthetic"
const line = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":1,"recordedAt":300}'
const backup = new TextEncoder().encode(`\uFEFF${line}\r\n \n${line}\n`)
const row = VerdictRow.make({
  itemId: "kg-answer:1",
  batchId: "A",
  verdict: "right",
  revision: 1,
  recordedAt: DateTime.makeUnsafe(300)
})
const lock = VerdictRow.make({ ...row, revision: 2, lockedAt: O.some(DateTime.makeUnsafe(400)) })
const later = VerdictRow.make({
  ...row,
  batchId: "B",
  verdict: "withdrawn",
  note: O.some("café\nsecond line"),
  recordedAt: DateTime.makeUnsafe(200)
})
const rows = [row, row, lock, later]
const numbered = (history: ReadonlyArray<VerdictRow>) =>
  A.map(history, (value, index) => ({ ordinal: index + 1, row: value }))
const entries = numbered(rows)

const reopen = (dataDirectory: string) =>
  ReviewQueueLive.pipe(
    Layer.provide(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
    Layer.build,
    Effect.map(Context.get(ReviewQueue))
  )

it.layer(Layer.merge(Platform, Digest.layerWebCrypto))("legacy verdict export", (it) => {
  it.effect("returns the exact backup when there are no later writes", () =>
    Effect.gen(function* () {
      for (const bytes of [new Uint8Array(), new TextEncoder().encode(" \r\n"), backup]) {
        const snapshot = yield* inspectVerdictSnapshot(identity, bytes)
        assertTrue(snapshot._tag === "Decoded")
        const original = A.flatMap(snapshot.frames, (frame) => (frame._tag === "Verdict" ? [frame.row] : []))
        const output = yield* prepareVerdictExport(identity, bytes, {
          source: snapshot.source,
          committed: original.length,
          entries: numbered(original)
        })
        assertTrue(output._tag === "Prepared")
        expect(A.fromIterable(output.bytes)).toEqual(A.fromIterable(bytes))
      }
    })
  )
  it.effect("preserves frozen bytes and appends new facts in global order across batches", () =>
    oneRun(
      Effect.gen(function* () {
        const { source } = yield* inspectVerdictSnapshot(identity, backup)
        const output = yield* prepareVerdictExport(identity, backup, { source, committed: 4, entries })
        assertTrue(output._tag === "Prepared")
        expect(A.take(output.bytes, backup.byteLength)).toEqual(A.fromIterable(backup))
        const dataDirectory = yield* temporaryDirectory
        const path = yield* Path.Path
        const fs = yield* FileSystem.FileSystem
        const file = path.join(dataDirectory, "verdicts.jsonl")
        yield* fs.writeFile(file, output.bytes)
        yield* TestClock.setTime(500)
        const judgment = (batchId: string) => RecordVerdictInput.make({ itemId: row.itemId, batchId, verdict: "right" })
        const accepted = yield* oneRun(
          Effect.gen(function* () {
            const queue = yield* reopen(dataDirectory)
            const restored = yield* queue.readLog
            expect(restored).toStrictEqual(rows)
            const refused = yield* Effect.flip(queue.recordVerdict(judgment("A")))
            expect(refused).toMatchObject({ _tag: "VerdictBatchLockedError", lockedAt: DateTime.makeUnsafe(400) })
            const unchanged = yield* fs.readFile(file)
            expect(A.fromIterable(unchanged)).toEqual(A.fromIterable(output.bytes))
            return yield* queue.recordVerdict(judgment("B"))
          })
        )
        expect(accepted).toStrictEqual(
          VerdictRow.make({ ...row, batchId: "B", revision: 2, recordedAt: DateTime.makeUnsafe(500) })
        )
        const restarted = yield* oneRun(Effect.flatMap(reopen(dataDirectory), (queue) => queue.readLog))
        expect(restarted).toStrictEqual([...rows, accepted])
        const rebuilt = yield* prepareVerdictExport(identity, backup, {
          source,
          committed: 5,
          entries: numbered(restarted)
        })
        assertTrue(rebuilt._tag === "Prepared")
        const written = yield* fs.readFile(file)
        expect(A.fromIterable(rebuilt.bytes)).toEqual(A.fromIterable(written))
      })
    )
  )
  it.effect("refuses missing, repeated or permuted ordinals even when the original rows are identical", () =>
    Effect.gen(function* () {
      const { source } = yield* inspectVerdictSnapshot(identity, backup)
      for (const invalid of [
        A.take(entries, 3),
        A.reverse(entries),
        A.map(entries, (entry) => ({ ...entry, ordinal: 1 }))
      ]) {
        const result = yield* prepareVerdictExport(identity, backup, { source, committed: 4, entries: invalid })
        expect(result._tag).toBe("IncompleteHistory")
      }
    })
  )
  it.effect("refuses a changed backup, an incomplete tail and any loss or alteration of the original prefix", () =>
    Effect.gen(function* () {
      const { source } = yield* inspectVerdictSnapshot(identity, backup)
      const history = { source, committed: 4, entries }
      const renamed = yield* prepareVerdictExport("other", backup, history)
      expect(renamed._tag).toBe("InvalidBackup")
      const tail = backup.subarray(0, backup.byteLength - 1)
      const partial = yield* inspectVerdictSnapshot(identity, tail)
      const truncated = yield* prepareVerdictExport(identity, tail, { ...history, source: partial.source })
      expect(truncated._tag).toBe("InvalidBackup")
      const changed = VerdictRow.make({ ...row, note: O.some("changed") })
      const altered = A.map(entries, (entry) => (entry.ordinal === 1 ? { ...entry, row: changed } : entry))
      const edited = yield* prepareVerdictExport(identity, backup, { ...history, entries: altered })
      expect(edited._tag).toBe("PrefixMismatch")
      const missing = yield* prepareVerdictExport(identity, backup, {
        source,
        committed: 1,
        entries: A.take(entries, 1)
      })
      expect(missing._tag).toBe("PrefixMismatch")
    })
  )
})
