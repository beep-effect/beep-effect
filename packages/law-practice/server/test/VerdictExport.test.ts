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

import { VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { inspectVerdictSnapshot, prepareVerdictExport } from "@beep/law-practice-server/internal/VerdictSnapshot"
import { VerdictLog } from "@beep/law-practice-use-cases/ReviewQueue"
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
const entries = A.map(rows, (value, index) => ({ ordinal: index + 1, row: value }))

it.layer(Layer.merge(Platform, Digest.layerWebCrypto))("legacy verdict export", (it) => {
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
        yield* fs.writeFile(path.join(dataDirectory, "verdicts.jsonl"), output.bytes)
        const stores = yield* Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory })))
        expect(yield* Context.get(stores, VerdictLog).rows).toStrictEqual(rows)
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
      expect((yield* prepareVerdictExport("other", backup, history))._tag).toBe("InvalidBackup")
      const tail = backup.subarray(0, backup.byteLength - 1)
      const partial = yield* inspectVerdictSnapshot(identity, tail)
      expect((yield* prepareVerdictExport(identity, tail, { ...history, source: partial.source }))._tag).toBe(
        "InvalidBackup"
      )
      const changed = VerdictRow.make({ ...row, note: O.some("changed") })
      const altered = A.map(entries, (entry) => (entry.ordinal === 1 ? { ...entry, row: changed } : entry))
      expect((yield* prepareVerdictExport(identity, backup, { ...history, entries: altered }))._tag).toBe(
        "PrefixMismatch"
      )
      expect(
        (yield* prepareVerdictExport(identity, backup, { source, committed: 1, entries: A.take(entries, 1) }))._tag
      ).toBe("PrefixMismatch")
    })
  )
})
