import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as TestClock from "effect/testing/TestClock"

import { VerdictRow } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive, VerdictLog } from "@beep/law-practice-use-cases/ReviewQueue"
import { it } from "@beep/test-runner"

import { Platform, oneRun, temporaryDirectory } from "./ServerAdapters.fixture.ts"

const files = (dataDirectory: string) => makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))
const reopen = (directory: string) =>
  ReviewQueueLive.pipe(Layer.provide(files(directory)), Layer.build, Effect.map(Context.get(ReviewQueue)))

const itemId = "kg-answer:1"
const first = VerdictRow.make({
  itemId,
  batchId: "A",
  verdict: "right",
  revision: 1,
  recordedAt: DateTime.makeUnsafe(300)
})
const locked = VerdictRow.make({ ...first, revision: 2, lockedAt: O.some(DateTime.makeUnsafe(400)) })
const withdrawn = VerdictRow.make({
  itemId,
  batchId: "B",
  verdict: "withdrawn",
  revision: 9,
  recordedAt: DateTime.makeUnsafe(200),
  note: O.some("café\nsecond line")
})
const original = new TextEncoder().encode(
  '\uFEFF{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":1,"recordedAt":300}\r\n \t\n'
)

it.layer(Platform)("verdict rollback rehearsal", (it) => {
  it.effect(
    "restoring the original alone loses the new lock and withdrawal, while a complete export survives another writer",
    () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const backup = yield* temporaryDirectory
          const destination = yield* temporaryDirectory
          const backupFile = path.join(backup, "verdicts.jsonl")
          const output = path.join(destination, "verdicts.jsonl")
          yield* fs.writeFile(backupFile, original)
          yield* fs.copyFile(backupFile, output)
          const read = (directory: string) => oneRun(Effect.flatMap(reopen(directory), (queue) => queue.readLog))
          const originalRows = yield* read(backup)
          expect(originalRows).toStrictEqual([first])

          yield* oneRun(
            Effect.gen(function* () {
              const stores = yield* Layer.build(files(destination))
              const log = Context.get(stores, VerdictLog)
              yield* log.append(locked)
              yield* log.append(withdrawn)
            })
          )
          const exported = [first, locked, withdrawn]
          const restored = yield* read(destination)
          expect(restored).toStrictEqual(exported)
          yield* TestClock.setTime(500)
          const judgment = (batchId: string) => RecordVerdictInput.make({ itemId, batchId, verdict: "right" })
          const accepted = yield* oneRun(
            Effect.gen(function* () {
              const queue = yield* reopen(destination)
              const refused = yield* Effect.flip(queue.recordVerdict(judgment("A")))
              expect(refused).toMatchObject({ _tag: "VerdictBatchLockedError", lockedAt: DateTime.makeUnsafe(400) })
              return yield* queue.recordVerdict(judgment("B"))
            })
          )
          expect(accepted).toStrictEqual(
            VerdictRow.make({
              itemId,
              batchId: "B",
              verdict: "right",
              revision: 10,
              recordedAt: DateTime.makeUnsafe(500)
            })
          )
          const restarted = yield* read(destination)
          expect(restarted).toStrictEqual([...exported, accepted])
          const frozen = yield* fs.readFile(backupFile)
          expect(A.fromIterable(frozen)).toEqual(A.fromIterable(original))
          const written = yield* fs.readFile(output)
          expect(A.take(written, original.byteLength)).toEqual(A.fromIterable(original))
        })
      )
  )
})
