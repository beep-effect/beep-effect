import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as TestClock from "effect/testing/TestClock"

import { VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"
import { Judgment, LockBatch, RecordVerdict } from "@beep/review-domain"
import { openVerdictWriter, resumeVerdictImport, sealVerdictJournal } from "@beep/review-host"

const itemId = "kg-answer:1"
const note = O.some("café\nsecond line")
const original = new TextEncoder().encode(
  '\uFEFF{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":300}\r\n'
)

const exportHistory = Effect.gen(function* () {
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, original)
  const input = { source: { identity: "synthetic", size: original.length, sha256 }, bytes: original }
  yield* resumeVerdictImport({ ...input, limit: 1 })
  const writer = yield* openVerdictWriter(input)
  const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
  yield* writer.send("lock", lock)
  const duplicate = yield* writer.send("duplicate", lock)
  expect(duplicate).toMatchObject({ _tag: "Rejected", error: { _tag: "BatchAlreadyLocked" } })
  const judgment = Judgment.make({ itemId, batchId: "B", verdict: "withdrawn", recordedAt: 200, note })
  const command = RecordVerdict.make({ judgment })
  yield* writer.send("withdraw", command)
  yield* writer.send("withdraw", command)
  return yield* sealVerdictJournal(input)
})

const legacy = (dataDirectory: string) =>
  ReviewQueueLive.pipe(
    Layer.provide(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
    Layer.build,
    Effect.map(Context.get(ReviewQueue))
  )

it.layer(Layer.mergeAll(NodeServices.layer, Reactivity.layer, Digest.layerWebCrypto))("Review rollback", (it) => {
  it.effect("reopens the sealed SQLite export in the original file queue and resumes numbering", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped()
      const driver = yield* P.isUndefined(process.versions.bun)
        ? Effect.promise(() => import("@effect/sql-sqlite-node/SqliteClient"))
        : Effect.promise(() => import("@beep/sqlite"))
      const sql = yield* driver.make({ filename: path.join(dir, "synthetic.sqlite") })
      const output = yield* Effect.provideService(exportHistory, SqlClient.SqlClient, sql)
      expect(output.slice(0, original.length)).toEqual(original)
      const file = path.join(dir, "verdicts.jsonl")
      yield* fs.writeFile(file, output)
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
        recordedAt: DateTime.makeUnsafe(200),
        note
      })
      expect(rows).toStrictEqual([first, locked, withdrawal])
      yield* TestClock.setTime(500)
      const next = (batchId: string) =>
        queue.recordVerdict(RecordVerdictInput.make({ itemId, batchId, verdict: "right" }))
      const refused = yield* Effect.flip(next("A"))
      expect(refused).toMatchObject({ _tag: "VerdictBatchLockedError", lockedAt: DateTime.makeUnsafe(400) })
      const accepted = yield* next("B")
      expect(accepted).toStrictEqual(
        VerdictRow.make({ itemId, batchId: "B", verdict: "right", revision: 2, recordedAt: DateTime.makeUnsafe(500) })
      )
      const reopened = yield* legacy(dir)
      const saved = yield* reopened.readLog
      expect(saved).toStrictEqual([...rows, accepted])
      const bytes = yield* fs.readFile(file)
      expect(bytes.slice(0, output.length)).toEqual(output)
    })
  )
})
