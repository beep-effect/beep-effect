/**
 * The review hub's JSONL stores over a real temporary directory: append and
 * read back, a corrupt line, idempotent item upserts, and the frozen v1 item
 * lines read beside v2 envelopes, held for repair and never rewritten. Every
 * row and item here is synthetic.
 */

import * as P4NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { describe, expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as P4FileSystem from "effect/FileSystem"
import * as FileSystem from "effect/FileSystem"
import * as P4Layer from "effect/Layer"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as P4Digest from "effect/crypto/Digest"
import * as TestClock from "effect/testing/TestClock"

import {
  AnswerRow,
  ReviewItem,
  VerdictRow,
  isCurrentReviewItem,
  isLegacyReviewItemImported
} from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { ReviewItemLine } from "@beep/law-practice-server/internal/ReviewItemLine"
import {
  AnswerLog,
  AnswerLogError,
  QuestionQueue,
  QuestionQueueLive,
  RecordAnswerInput
} from "@beep/law-practice-use-cases/QuestionQueue"
import { ReviewItemStore, ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore"
import {
  RecordVerdictInput,
  ReviewQueue,
  ReviewQueueLive,
  VerdictLog,
  VerdictLogError
} from "@beep/law-practice-use-cases/ReviewQueue"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

import { Platform, oneRun, temporaryDirectory } from "./ServerAdapters.fixture.ts"

const recordedAt = DateTime.makeUnsafe(1_760_400_000_000)

const verdict = VerdictRow.make({
  itemId: "kg-answer:1",
  batchId: "sitting-1",
  verdict: "right",
  revision: 1,
  recordedAt
})
const answer = AnswerRow.cases.decided.make({ itemId: "question:1", optionId: "keep-date", revision: 1, recordedAt })
const item = (itemId: string, text: string) => ReviewItem.cases["kg-answer"].make({ itemId, text, sourceRefs: [] })

const storesIn = Effect.fnUntraced(function* (subdirectory: string) {
  const path = yield* Path.Path
  const temporaryDirectory1 = yield* temporaryDirectory
  const dataDirectory = path.join(temporaryDirectory1, subdirectory)
  const stores = yield* Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory })))
  return { dataDirectory, stores }
})

const lineCount = Effect.fnUntraced(function* (file: string) {
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  return A.length(A.filter(Str.split(text, "\n"), Str.isNonEmpty))
})

const parseJson = S.decodeUnknownEffect(S.fromJsonString(S.Unknown))
const decodeVerdict = S.decodeEffect(S.fromJsonString(VerdictRow))

const queueIn = (dataDirectory: string) =>
  ReviewQueueLive.pipe(
    Layer.provide(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
    Layer.build,
    Effect.map((services) => Context.get(services, ReviewQueue))
  )

const tiedVerdicts = [
  '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","note":"first","revision":1,"recordedAt":300}',
  '{"itemId":"kg-answer:1","batchId":"A","verdict":"wrong","revision":2,"recordedAt":200}',
  '{"itemId":"kg-answer:1","batchId":"B","verdict":"partly","revision":1,"recordedAt":300}'
]

const ANSWERS_WRITTEN_BY_AN_EARLIER_RELEASE = [
  '{"state":"decided","itemId":"question:1","revision":1,"recordedAt":1760400000000,"note":"Synthetic note","optionId":"keep-date"}',
  '{"state":"pending-on-client","itemId":"question:1","revision":2,"recordedAt":1760400001000,"resurfaceOn":"2030-01-09"}',
  '{"state":"keep-reminding","itemId":"question:1","revision":3,"recordedAt":1760400002000}',
  '{"state":"withdrawn","itemId":"question:1","revision":4,"recordedAt":1760400003000}'
]

const VERDICTS_WRITTEN_BY_AN_EARLIER_RELEASE = [
  '{"itemId":"kg-answer:1","batchId":"sitting-1","verdict":"right","revision":1,"recordedAt":1760400000000}',
  '{"itemId":"kg-answer:1","batchId":"sitting-1","verdict":"wrong","note":"Synthetic note","revision":2,"recordedAt":1760400001000}',
  '{"itemId":"kg-answer:2","batchId":"sitting-1","verdict":"partly","revision":1,"recordedAt":1760400002000,"lockedAt":1760400003000}',
  '{"itemId":"kg-answer:3","batchId":"sitting-2","verdict":"withdrawn","revision":1,"recordedAt":1760400004000}'
]

const parsedLinesOf = Effect.fnUntraced(function* (file: string) {
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  return yield* Effect.forEach(A.filter(Str.split(text, "\n"), Str.isNonEmpty), (line) => parseJson(line), {
    concurrency: 1
  })
})

describe("@beep/law-practice-server ReviewFiles", () => {
  it.layer(Platform, { timeout: "10 seconds" })("over a temporary data directory", (it) => {
    it.effect("uses the selected verdict log exclusively and keeps answers and items in the hub directory", () =>
      oneRun(
        Effect.gen(function* () {
          const { stores: candidate } = yield* storesIn("candidate")
          const { dataDirectory, stores: original } = yield* storesIn("hub")
          const selected = Context.get(candidate, VerdictLog)
          const stores = yield* Layer.build(
            makeReviewFilesLayer({ config: ReviewFilesConfig.make({ dataDirectory }), verdictLog: selected })
          )
          const finding = item("kg-answer:1", "Synthetic finding")
          const verdicts = Context.get(stores, VerdictLog)
          expect(verdicts).toBe(selected)
          yield* verdicts.append(verdict)
          yield* Context.get(stores, AnswerLog).append(answer)
          yield* Context.get(stores, ReviewItemStore).upsert([finding])
          const history = yield* selected.rows
          const untouched = yield* Context.get(original, VerdictLog).rows
          const answers = yield* Context.get(original, AnswerLog).rows
          const items = yield* Context.get(original, ReviewItemStore).list
          expect(history).toStrictEqual([verdict])
          expect(untouched).toStrictEqual([])
          expect(answers).toStrictEqual([answer])
          expect(items).toStrictEqual([finding])
        })
      )
    )

    it.effect("preserves cross-batch tie order through a lock, a restart and a later judgment", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const directory = yield* temporaryDirectory
          const file = path.join(directory, "verdicts.jsonl")
          const original = `${A.join(tiedVerdicts, "\r\n")}\r\n`
          yield* fs.writeFileString(file, original)
          const candidate = item("kg-answer:1", "Synthetic finding")
          const judgment = (batchId: string) =>
            RecordVerdictInput.make({ itemId: candidate.itemId, batchId, verdict: "right" })
          yield* TestClock.setTime(400)
          const lock = yield* oneRun(Effect.flatMap(queueIn(directory), (queue) => queue.lockBatch("A")))
          expect(lock).toStrictEqual(
            VerdictRow.make({
              itemId: candidate.itemId,
              batchId: "A",
              verdict: "right",
              note: O.some("first"),
              revision: 3,
              recordedAt: DateTime.makeUnsafe(300),
              lockedAt: O.some(DateTime.makeUnsafe(400))
            })
          )
          yield* TestClock.setTime(500)
          const appended = yield* Effect.gen(function* () {
            const queue = yield* queueIn(directory)
            const open = yield* queue.openItems([candidate])
            expect(open).toStrictEqual([candidate])
            const refused = yield* Effect.flip(queue.recordVerdict(judgment("A")))
            expect(refused).toMatchObject({
              _tag: "VerdictBatchLockedError",
              batchId: "A",
              lockedAt: DateTime.makeUnsafe(400)
            })
            return yield* queue.recordVerdict(judgment("B"))
          }).pipe(oneRun)
          expect(appended).toStrictEqual(
            VerdictRow.make({
              itemId: candidate.itemId,
              batchId: "B",
              verdict: "right",
              revision: 2,
              recordedAt: DateTime.makeUnsafe(500)
            })
          )
          yield* Effect.gen(function* () {
            const queue = yield* queueIn(directory)
            const open = yield* queue.openItems([candidate])
            expect(open).toStrictEqual([])
            const rows = yield* queue.readLog
            const initial = yield* Effect.forEach(tiedVerdicts, (line) => decodeVerdict(line), { concurrency: 1 })
            expect(rows).toStrictEqual([...initial, lock, appended])
          }).pipe(oneRun)
          const contents = yield* fs.readFileString(file)
          expect(Str.startsWith(original)(contents)).toBe(true)
        }).pipe(Effect.provideServiceEffect(Clock.Clock, TestClock.make()))
      )
    )

    it.effect("keeps duplicate judgments and distinguishes revision order from the closing item at every prefix", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const directory = yield* temporaryDirectory
          const file = (yield* Path.Path).join(directory, "verdicts.jsonl")
          const first = item("kg-answer:1", "First")
          const second = item("kg-answer:2", "Second")
          const candidates = [first, second]
          const high = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":9,"recordedAt":100}'
          const tied =
            '{"itemId":"kg-answer:2","batchId":"A","verdict":"partly","note":"café","revision":4,"recordedAt":300}'
          const lines = [high, high, ...tiedVerdicts, tied]
          const expected = [candidates, [second], [second], [second], [second], candidates, candidates]
          expect(expected).toHaveLength(A.length(lines) + 1)
          yield* Effect.forEach(
            expected,
            (open, count) =>
              oneRun(
                Effect.gen(function* () {
                  const prefix = A.take(lines, count)
                  const bytes = A.join(
                    A.map(prefix, (line) => `${line}\r\n \t\n`),
                    ""
                  )
                  yield* fs.writeFileString(file, bytes)
                  const queue = yield* queueIn(directory)
                  const rows = yield* Effect.forEach(prefix, (line) => decodeVerdict(line), { concurrency: 1 })
                  const replayed = yield* queue.readLog
                  expect(replayed).toStrictEqual(rows)
                  const visible = yield* queue.openItems(candidates)
                  expect(visible).toStrictEqual(open)
                  const unchanged = yield* fs.readFileString(file)
                  expect(unchanged).toBe(bytes)
                })
              ),
            { concurrency: 1, discard: true }
          )
          yield* TestClock.setTime(150)
          const input = RecordVerdictInput.make({ itemId: first.itemId, batchId: "A", verdict: "wrong" })
          const appended = yield* oneRun(Effect.flatMap(queueIn(directory), (queue) => queue.recordVerdict(input)))
          expect(appended.revision).toBe(10)
          yield* TestClock.setTime(500)
          const lock = yield* oneRun(Effect.flatMap(queueIn(directory), (queue) => queue.lockBatch("A")))
          expect(lock).toStrictEqual(
            VerdictRow.make({
              itemId: second.itemId,
              batchId: "A",
              verdict: "partly",
              note: O.some("café"),
              recordedAt: DateTime.makeUnsafe(300),
              revision: 5,
              lockedAt: O.some(DateTime.makeUnsafe(500))
            })
          )
          const queue = yield* queueIn(directory)
          const remaining = yield* queue.openItems(candidates)
          expect(remaining).toStrictEqual(candidates)
          const initial = yield* Effect.forEach(lines, (line) => decodeVerdict(line), { concurrency: 1 })
          const history = yield* queue.readLog
          expect(history).toStrictEqual([...initial, appended, lock])
        }).pipe(Effect.provideServiceEffect(Clock.Clock, TestClock.make()))
      )
    )

    it.effect(
      "returns the first physical lock time after restart and leaves refused writes byte-for-byte unchanged",
      () =>
        oneRun(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const directory = yield* temporaryDirectory
            const file = (yield* Path.Path).join(directory, "verdicts.jsonl")
            const original = A.join(
              [
                ...tiedVerdicts,
                '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":3,"recordedAt":300,"lockedAt":600}',
                '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":4,"recordedAt":300,"lockedAt":400}',
                ""
              ],
              "\r\n"
            )
            yield* fs.writeFileString(file, original)
            const before = yield* fs.readFile(file)
            const queue = yield* queueIn(directory)
            const input = RecordVerdictInput.make({ itemId: "kg-answer:2", batchId: "A", verdict: "wrong" })
            const refusal = { _tag: "VerdictBatchLockedError", batchId: "A", lockedAt: DateTime.makeUnsafe(600) }
            const writeError = yield* Effect.flip(queue.recordVerdict(input))
            expect(writeError).toMatchObject(refusal)
            const lockError = yield* Effect.flip(queue.lockBatch("A"))
            expect(lockError).toMatchObject(refusal)
            const emptyError = yield* Effect.flip(queue.lockBatch("empty"))
            expect(emptyError).toMatchObject({
              _tag: "VerdictBatchEmptyError",
              batchId: "empty"
            })
            const after = yield* fs.readFile(file)
            expect(A.fromIterable(after)).toStrictEqual(A.fromIterable(before))
          })
        )
    )

    it.effect("respects an existing answer claim without blocking verdicts", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const { dataDirectory, stores } = yield* storesIn("answer-claim")
          const log = Context.get(stores, AnswerLog)
          const lock = (yield* Path.Path).join(dataDirectory, "answers.jsonl.lock")
          yield* fs.makeDirectory(dataDirectory, { recursive: true })
          yield* fs.writeFileString(lock, "holder", { flag: "wx" })
          const busy = yield* Effect.flip(log.append(answer))
          expect(busy).toMatchObject({ _tag: "AnswerLogError", operation: "append" })
          yield* Context.get(stores, VerdictLog).append(verdict)
          const contents = yield* fs.readFileString(lock)
          expect(contents).toBe("holder")
          yield* fs.remove(lock)
          yield* log.append(answer)
          const rows = yield* log.rows
          expect(rows).toStrictEqual([answer])
          const held = yield* fs.exists(lock)
          expect(held).toBe(false)
        })
      )
    )

    it.effect("rejects a stale answer snapshot and retries from the winning revision", () =>
      oneRun(
        Effect.gen(function* () {
          const { dataDirectory, stores } = yield* storesIn("answer-race")
          const log = Context.get(stores, AnswerLog)
          const item = yield* S.decodeEffect(ReviewItem.cases.question)({
            kind: "question",
            itemId: answer.itemId,
            text: "Keep the date?",
            sourceRefs: [],
            facts: [],
            options: [
              { optionId: "keep-date", label: "Keep" },
              { optionId: "move-date", label: "Move" }
            ]
          })
          const input = { item, answer: RecordAnswerInput.cases.withdrawn.make({ itemId: item.itemId }) }
          const queue = yield* QuestionQueueLive.pipe(
            Layer.provide(Layer.succeed(AnswerLog, { ...log, rows: Effect.succeed([]) })),
            Layer.build,
            Effect.map(Context.get(QuestionQueue))
          )
          const other = yield* Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory })))
          yield* Context.get(other, AnswerLog).append(answer)
          const conflict = yield* Effect.flip(queue.recordAnswer(input))
          expect(conflict).toMatchObject({ _tag: "AnswerLogError", operation: "append" })
          const unchanged = yield* log.rows
          expect(unchanged).toStrictEqual([answer])
          const fresh = yield* QuestionQueueLive.pipe(
            Layer.provide(Layer.succeed(AnswerLog, log)),
            Layer.build,
            Effect.map(Context.get(QuestionQueue))
          )
          const next = yield* fresh.recordAnswer(input)
          expect(next.revision).toBe(2)
          const saved = yield* log.rows
          expect(saved).toStrictEqual([answer, next])
        })
      )
    )

    it.effect("rejects stale judgments and locks after another queue commits", () =>
      oneRun(
        Effect.gen(function* () {
          const { dataDirectory, stores } = yield* storesIn("competing")
          const log = Context.get(stores, VerdictLog)
          const winner = yield* queueIn(dataDirectory)
          const input = RecordVerdictInput.make({ itemId: verdict.itemId, batchId: verdict.batchId, verdict: "right" })
          const queueAt = (rows: ReadonlyArray<VerdictRow>) =>
            ReviewQueueLive.pipe(
              Layer.provide(Layer.succeed(VerdictLog, { ...log, rows: Effect.succeed(rows) })),
              Layer.build,
              Effect.map(Context.get(ReviewQueue))
            )
          const stale = yield* queueAt([])
          const first = yield* winner.recordVerdict(input)
          const conflict = yield* Effect.flip(stale.recordVerdict(input))
          expect(conflict).toMatchObject({ _tag: "VerdictLogError", reason: "Verdict history changed" })
          const beforeLock = yield* queueAt([first])
          const locked = yield* winner.lockBatch(verdict.batchId)
          const late = yield* Effect.flip(beforeLock.recordVerdict(input))
          const duplicate = yield* Effect.flip(beforeLock.lockBatch(verdict.batchId))
          expect(late).toEqual(conflict)
          expect(duplicate).toEqual(conflict)
          const saved = yield* log.rows
          expect(saved).toStrictEqual([first, locked])
        })
      )
    )

    it.effect("preserves another writer's claim and resumes only after release", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const directory = yield* temporaryDirectory
          const lock = (yield* Path.Path).join(directory, "verdicts.jsonl.lock")
          const queue = yield* queueIn(directory)
          const input = RecordVerdictInput.make({ itemId: verdict.itemId, batchId: verdict.batchId, verdict: "right" })
          yield* fs.writeFileString(lock, "holder", { flag: "wx" })
          const busy = yield* Effect.flip(queue.recordVerdict(input))
          expect(busy).toMatchObject({ _tag: "VerdictLogError", operation: "append" })
          const contents = yield* fs.readFileString(lock)
          expect(contents).toBe("holder")
          yield* fs.remove(lock)
          const accepted = yield* queue.recordVerdict(input)
          expect(accepted.revision).toBe(1)
          const held = yield* fs.exists(lock)
          expect(held).toBe(false)
        })
      )
    )

    it.effect("keeps a synced verdict and blocks the next writer when claim removal fails", () =>
      oneRun(
        Effect.gen(function* () {
          const directory = yield* temporaryDirectory
          const fs = yield* FileSystem.FileSystem
          const lock = (yield* Path.Path).join(directory, "verdicts.jsonl.lock")
          const denied = PlatformError.systemError({ module: "FileSystem", method: "remove", _tag: "PermissionDenied" })
          const faulty = FileSystem.FileSystem.of({
            ...fs,
            remove: Effect.fn("ReviewFilesTest.remove")((path, options) =>
              path === lock ? Effect.fail(denied) : fs.remove(path, options)
            )
          })
          const writer = yield* queueIn(directory).pipe(Effect.provideService(FileSystem.FileSystem, faulty))
          const input = RecordVerdictInput.make({ itemId: verdict.itemId, batchId: verdict.batchId, verdict: "right" })
          const accepted = yield* writer.recordVerdict(input)
          const reopened = yield* queueIn(directory)
          const refused = yield* Effect.flip(reopened.recordVerdict(input))
          expect(refused).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
          const saved = yield* reopened.readLog
          expect(saved).toStrictEqual([accepted])
        })
      )
    )

    it.effect("reports filesystem failures through each store and permits recovery", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          let denyRead = false
          let denyWrite = true
          const denied = PlatformError.systemError({ module: "FileSystem", method: "open", _tag: "PermissionDenied" })
          const faulty = FileSystem.FileSystem.of({
            ...fs,
            exists: Effect.fn("ReviewFilesTest.exists")((path) =>
              Effect.suspend(() => (denyRead ? Effect.fail(denied) : fs.exists(path)))
            ),
            open: Effect.fn("ReviewFilesTest.open")((path, options) =>
              Effect.suspend(() => (denyWrite ? Effect.fail(denied) : fs.open(path, options)))
            )
          })
          const { stores } = yield* storesIn("faults").pipe(Effect.provideService(FileSystem.FileSystem, faulty))
          const verdicts = Context.get(stores, VerdictLog)
          const answers = Context.get(stores, AnswerLog)
          const items = Context.get(stores, ReviewItemStore)
          const verdictWrite = yield* verdicts.append(verdict).pipe(Effect.flip)
          expect(verdictWrite).toMatchObject({ _tag: "VerdictLogError", operation: "append" })
          const answerWrite = yield* answers.append(answer).pipe(Effect.flip)
          expect(answerWrite).toMatchObject({ _tag: "AnswerLogError", operation: "append" })
          const itemWrite = yield* items.upsert([item("kg-answer:1", "Synthetic")]).pipe(Effect.flip)
          expect(itemWrite).toMatchObject({ _tag: "ReviewItemStoreError", operation: "upsert" })
          denyRead = true
          const verdictRead = yield* verdicts.rows.pipe(Effect.flip)
          expect(verdictRead).toMatchObject({ operation: "read", reason: "verdicts.jsonl cannot be read" })
          const answerRead = yield* answers.rows.pipe(Effect.flip)
          expect(answerRead).toMatchObject({ operation: "read" })
          const itemRead = yield* items.list.pipe(Effect.flip)
          expect(itemRead).toMatchObject({ operation: "read", reason: "items.jsonl cannot be read" })
          denyRead = false
          denyWrite = false
          yield* verdicts.append(verdict)
          yield* answers.append(answer)
          yield* items.upsert([item("kg-answer:1", "Synthetic")])
          const recoveredVerdicts = yield* verdicts.rows
          const recoveredAnswers = yield* answers.rows
          const recoveredItems = yield* items.list
          expect(recoveredVerdicts).toEqual([verdict])
          expect(recoveredAnswers).toEqual([answer])
          expect(recoveredItems).toEqual([item("kg-answer:1", "Synthetic")])
        })
      )
    )
    it.effect("appends rows and reads them back, creating the directory", () =>
      oneRun(
        Effect.gen(function* () {
          const { dataDirectory, stores } = yield* storesIn("hub")
          const verdicts = Context.get(stores, VerdictLog)
          const answers = Context.get(stores, AnswerLog)

          const rows2 = yield* verdicts.rows
          expect(rows2).toStrictEqual([])
          yield* verdicts.append(verdict)
          yield* verdicts.append(verdict)
          yield* answers.append(answer)

          const rows3 = yield* verdicts.rows
          expect(rows3).toStrictEqual([verdict, verdict])
          const rows4 = yield* answers.rows
          expect(rows4).toStrictEqual([answer])
          const path = yield* Path.Path
          const lineCount5 = yield* lineCount(path.join(dataDirectory, "verdicts.jsonl"))
          expect(lineCount5).toBe(2)
          const mode = (yield* (yield* FileSystem.FileSystem).stat(path.join(dataDirectory, "answers.jsonl"))).mode
          expect(mode & 0o077).toBe(0)
        })
      )
    )

    it.effect("reads answers and verdicts in the format on disk, and appends them with the same content", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const { dataDirectory, stores } = yield* storesIn("format-on-disk")
          const verdicts = Context.get(stores, VerdictLog)
          const answers = Context.get(stores, AnswerLog)
          const verdictFile = path.join(dataDirectory, "verdicts.jsonl")
          const answerFile = path.join(dataDirectory, "answers.jsonl")
          yield* fs.makeDirectory(dataDirectory, { recursive: true })
          yield* fs.writeFileString(verdictFile, `${A.join(VERDICTS_WRITTEN_BY_AN_EARLIER_RELEASE, "\n")}\n`)
          yield* fs.writeFileString(answerFile, `${A.join(ANSWERS_WRITTEN_BY_AN_EARLIER_RELEASE, "\n")}\n`)
          const verdictLinesBefore = yield* parsedLinesOf(verdictFile)
          const answerLinesBefore = yield* parsedLinesOf(answerFile)

          const verdictRows = yield* verdicts.rows
          const answerRows = yield* answers.rows
          yield* Effect.forEach(verdictRows, (row) => verdicts.append(row), { concurrency: 1 })
          yield* Effect.forEach(answerRows, (row) => answers.append(row), { concurrency: 1 })
          const verdictLines = yield* parsedLinesOf(verdictFile)
          const answerLines = yield* parsedLinesOf(answerFile)

          expect(A.map(verdictRows, (row) => row.verdict)).toStrictEqual(["right", "wrong", "partly", "withdrawn"])
          expect(A.map(answerRows, (row) => row.state)).toStrictEqual([
            "decided",
            "pending-on-client",
            "keep-reminding",
            "withdrawn"
          ])
          expect(verdictLines).toStrictEqual([...verdictLinesBefore, ...verdictLinesBefore])
          expect(answerLines).toStrictEqual([...answerLinesBefore, ...answerLinesBefore])
        })
      )
    )

    it.effect("reads every complete row while the last line is still being written", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const { dataDirectory, stores } = yield* storesIn("in-progress")
          const verdicts = Context.get(stores, VerdictLog)
          const file = path.join(dataDirectory, "verdicts.jsonl")
          yield* verdicts.append(verdict)
          yield* verdicts.append(verdict)
          const argument = Str.slice(0, 30)
          const readFileString1 = yield* fs.readFileString(file)
          const halfRow = argument(readFileString1)
          yield* fs.writeFileString(file, halfRow, { flag: "a" })

          const rows6 = yield* verdicts.rows
          expect(
            rows6,
            "half a third row with no line break is still being appended, so it is not read yet"
          ).toStrictEqual([verdict, verdict])
          const existing = yield* fs.readFile(file)
          const verdictFailure = yield* Effect.flip(verdicts.append(verdict))
          expect(verdictFailure).toMatchObject({ operation: "append" })
          const preservedBytes = yield* fs.readFile(file)
          expect(preservedBytes).toStrictEqual(existing)
          const visibleVerdicts = yield* verdicts.rows
          expect(visibleVerdicts).toStrictEqual([verdict, verdict])
        })
      )
    )

    it.effect("preserves unfinished answers and items until the original writer completes each row", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const { dataDirectory, stores } = yield* storesIn("unfinished")
          const answers = Context.get(stores, AnswerLog)
          const items = Context.get(stores, ReviewItemStore)
          const first = item("kg-answer:1", "First")
          const second = item("kg-answer:2", "Second")
          const answerFile = path.join(dataDirectory, "answers.jsonl")
          const itemFile = path.join(dataDirectory, "items.jsonl")
          yield* answers.append(answer)
          yield* items.upsert([first])
          const answerText = yield* fs.readFileString(answerFile)
          const itemText = yield* fs.readFileString(itemFile)
          const pendingAnswer = Str.slice(0, -1)(answerText)
          const pendingItem = Str.slice(0, -1)(itemText)
          yield* fs.writeFileString(answerFile, pendingAnswer)
          yield* fs.writeFileString(itemFile, pendingItem)
          const pendingAnswers = yield* answers.rows
          expect(pendingAnswers).toStrictEqual([])
          const pendingItems = yield* items.list
          expect(pendingItems).toStrictEqual([])
          const answerFailure = yield* Effect.flip(answers.append(answer))
          expect(answerFailure).toMatchObject({ operation: "append" })
          const upsertFailure = yield* Effect.flip(items.upsert([second]))
          expect(upsertFailure).toMatchObject({ operation: "upsert" })
          const repairFailure = yield* Effect.flip(items.repair([second]))
          expect(repairFailure).toMatchObject({ operation: "upsert" })
          const preservedAnswer = yield* fs.readFileString(answerFile)
          expect(preservedAnswer).toBe(pendingAnswer)
          const preservedItem = yield* fs.readFileString(itemFile)
          expect(preservedItem).toBe(pendingItem)
          yield* fs.writeFileString(answerFile, "\n", { flag: "a" })
          yield* fs.writeFileString(itemFile, "\r\n", { flag: "a" })
          yield* answers.append(answer)
          yield* items.upsert([first, second])
          const completedAnswers = yield* answers.rows
          expect(completedAnswers).toStrictEqual([answer, answer])
          const completedItems = yield* items.list
          expect(completedItems).toStrictEqual([first, second])
          const itemCount = yield* lineCount(itemFile)
          expect(itemCount).toBe(2)
        })
      )
    )

    it.effect("fails the read on a line that does not decode, naming only the file and line", () =>
      oneRun(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const { dataDirectory, stores } = yield* storesIn("corrupt")
          yield* Context.get(stores, VerdictLog).append(verdict)
          yield* fs.writeFileString(path.join(dataDirectory, "verdicts.jsonl"), '{"itemId":"kg-answer:1"}\n', {
            flag: "a"
          })
          yield* fs.writeFileString(path.join(dataDirectory, "items.jsonl"), "not json\n")
          yield* fs.writeFileString(path.join(dataDirectory, "answers.jsonl"), "{}\n")

          const verdictFailure = yield* Effect.flip(Context.get(stores, VerdictLog).rows)
          const itemFailure = yield* Effect.flip(Context.get(stores, ReviewItemStore).list)
          const answerFailure = yield* Effect.flip(Context.get(stores, AnswerLog).rows)

          expect(S.is(VerdictLogError)(verdictFailure) && verdictFailure.reason).toBe(
            "verdicts.jsonl line 2 does not decode"
          )
          expect(S.is(ReviewItemStoreError)(itemFailure) && itemFailure.reason).toBe(
            "items.jsonl line 1 does not decode"
          )
          expect(S.is(AnswerLogError)(answerFailure) && answerFailure.operation).toBe("read")
        })
      )
    )

    it.effect("upserts items by id: the latest version wins and unchanged items are not written again", () =>
      oneRun(
        Effect.gen(function* () {
          const path = yield* Path.Path
          const { dataDirectory, stores } = yield* storesIn("items")
          const store = Context.get(stores, ReviewItemStore)
          const file = path.join(dataDirectory, "items.jsonl")

          yield* store.upsert([item("kg-answer:1", "First answer."), item("kg-answer:2", "Second answer.")])
          yield* store.upsert([item("kg-answer:1", "First answer."), item("kg-answer:2", "Second answer.")])
          const once = yield* lineCount(file)
          yield* store.upsert([item("kg-answer:1", "First answer, revised.")])
          yield* store.upsert([item("kg-answer:1", "First answer, revised.")])

          expect(once).toBe(2)
          const lineCount7 = yield* lineCount(file)
          expect(lineCount7).toBe(3)
          const list8 = yield* store.list
          expect(A.map(list8, ({ itemId, text }) => `${itemId} ${text}`)).toStrictEqual([
            "kg-answer:1 First answer, revised.",
            "kg-answer:2 Second answer."
          ])
        })
      )
    )
  })
})

const itemLine = S.fromJsonString(ReviewItemLine)
const jsonValue = S.fromJsonString(S.Unknown)
const V1_DIGEST = "efb61f17d3037fba9accf6e03980808b377afcce4e625b4fb2596c229c3939bc"
const V2_DIGEST = "193deff2bee77d565e7636e45713b3b2ed86c3ac13feceebe9cb5801f400ac6e"

const readFixture = Effect.fnUntraced(function* (name: string) {
  const fs = yield* P4FileSystem.FileSystem
  const fixtureRoot = yield* fs.realPath(".")
  const fixturePath = yield* fs.realPath(`test/fixtures/${name}`)
  expect(fixturePath).toBe(`${fixtureRoot}/test/fixtures/${name}`)
  return yield* fs.readFileString(fixturePath)
})

const sha256Of = Effect.fnUntraced(function* (text: string) {
  const digest = yield* P4Digest.Digest
  return yield* digest.digestHex(P4Digest.sha256, new TextEncoder().encode(text))
})

const nonEmptyLines = (text: string) => A.filter(Str.split(text, "\n"), Str.isNonEmpty)

const summaryOf = (items: ReadonlyArray<typeof ReviewItemLine.Type>) =>
  A.map(items, (stored) =>
    isLegacyReviewItemImported(stored)
      ? `${stored.itemId} import ${A.join(
          A.map(stored.unresolved, ({ fieldPath }) => fieldPath),
          ","
        )}`
      : `${stored.itemId} current ${stored.text}`
  )

const repaired = ReviewItem.cases["kg-answer"].make({
  itemId: "kg-answer:freeze:1",
  text: "Synthetic answer",
  sourceRefs: []
})

const resolvableV1 =
  '{"kind":"question","itemId":"question:v1:resolvable","text":"Keep the synthetic date?","sourceRefs":[{"boxFileId":"1234567890","quote":{"exact":"synthetic passage","suffix":"after"}}],"facts":[{"text":"Synthetic fact","sourceRefs":[{"boxFileId":"1234567890","quote":{"exact":"synthetic"}}]}],"options":[{"optionId":"keep","label":"Keep"},{"optionId":"move","label":"Move"}]}'
const resolvableV2 =
  '{"format":"review-item/v2","item":{"kind":"question","itemId":"question:v1:resolvable","text":"Keep the synthetic date?","sourceRefs":[{"boxFileId":"1234567890","quote":{"_tag":"Quote","exact":"synthetic passage","suffix":"after"}}],"facts":[{"text":"Synthetic fact","sourceRefs":[{"boxFileId":"1234567890","quote":{"_tag":"Quote","exact":"synthetic"}}]}],"options":[{"optionId":"keep","label":"Keep"},{"optionId":"move","label":"Move"}]}}'

it.layer(P4Layer.merge(P4NodeFileSystem.layer, P4Digest.layerWebCrypto), {
  timeout: "10 seconds",
  excludeTestServices: true
})("P4 frozen formats", (it) => {
  it.effect("P4 format freeze: review-items-v1.jsonl keeps its raw digest and reads through the frozen v1 reader", () =>
    Effect.gen(function* () {
      const text = yield* readFixture("review-items-v1.jsonl")
      const rawDigest = yield* sha256Of(text)
      expect(rawDigest).toBe(V1_DIGEST)
      const lines = nonEmptyLines(text)
      const rows = yield* Effect.forEach(lines, (line) => S.decodeEffect(itemLine)(line), { concurrency: 1 })
      expect(summaryOf(rows)).toStrictEqual([
        "kg-answer:freeze:1 import sourceRefs[1].quote",
        "kg-answer:freeze:2 current Synthetic answer without sources",
        "question:freeze:1 import sourceRefs[1].quote,facts[0].sourceRefs[1].quote"
      ])
      const imports = A.filter(rows, isLegacyReviewItemImported)
      expect(A.map(imports, ({ unresolved }) => unresolved[0])).toStrictEqual(
        A.map(["kg-answer:freeze:1", "question:freeze:1"], (itemId) =>
          expect.objectContaining({
            exact: "",
            itemId,
            prefix: O.some(""),
            reason: "empty-legacy-quote",
            suffix: O.some(""),
            locator: { boxFileId: "1234567890", page: O.some(1), crop: O.none() }
          })
        )
      )
      const raws = yield* Effect.forEach(
        A.filter(lines, (line) => !Str.includes("freeze:2")(line)),
        (line) => S.decodeEffect(jsonValue)(line),
        { concurrency: 1 }
      )
      expect(A.map(imports, ({ raw }) => raw)).toStrictEqual(raws)
      const refused = yield* Effect.forEach(imports, (row) => Effect.flip(S.encodeEffect(itemLine)(row)), {
        concurrency: 1
      })
      expect(A.map(refused, ({ _tag }) => _tag)).toStrictEqual(["SchemaError", "SchemaError"])
      const rewritten = yield* Effect.forEach(
        A.filter(rows, isCurrentReviewItem),
        (row) => S.encodeEffect(itemLine)(row),
        {
          concurrency: 1
        }
      )
      expect(rewritten).toStrictEqual([
        '{"format":"review-item/v2","item":{"kind":"kg-answer","itemId":"kg-answer:freeze:2","text":"Synthetic answer without sources","sourceRefs":[]}}'
      ])
    })
  )

  it.effect("P4 format freeze: review-items-v2.jsonl keeps its raw digest and round-trips exactly", () =>
    Effect.gen(function* () {
      const text = yield* readFixture("review-items-v2.jsonl")
      const rawDigest = yield* sha256Of(text)
      expect(rawDigest).toBe(V2_DIGEST)
      const lines = nonEmptyLines(text)
      const rows = yield* Effect.forEach(lines, (line) => S.decodeEffect(itemLine)(line), { concurrency: 1 })
      expect(summaryOf(rows)).toStrictEqual([
        "kg-answer:freeze:3 current Synthetic answer written as v2",
        "question:freeze:2 current Keep the second synthetic date?"
      ])
      const encoded = yield* Effect.forEach(rows, (row) => S.encodeEffect(itemLine)(row), { concurrency: 1 })
      expect(encoded).toStrictEqual(lines)
    })
  )

  it.effect(
    "tags a resolvable v1 quote, keeping its prefix and suffix keys exactly, and refuses a malformed v1 row",
    () =>
      Effect.gen(function* () {
        const current = yield* S.decodeEffect(itemLine)(resolvableV1)
        assertTrue(isCurrentReviewItem(current))
        const encoded = yield* S.encodeEffect(itemLine)(current)
        expect(encoded).toBe(resolvableV2)
        const malformed = yield* Effect.flip(S.decodeEffect(itemLine)('{"kind":"kg-answer"}'))
        expect(malformed._tag).toBe("SchemaError")
      })
  )
})

it.layer(P4Layer.merge(Platform, P4Digest.layerWebCrypto), { timeout: "10 seconds" })(
  "ReviewFiles over mixed v1 and v2 item lines",
  (it) => {
    it.effect(
      "reopens a store after reading mixed lines and after appends, holding imports and keeping old bytes",
      () =>
        oneRun(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path
            const v1 = yield* readFixture("review-items-v1.jsonl")
            const v2 = yield* readFixture("review-items-v2.jsonl")
            const root = yield* temporaryDirectory
            const dataDirectory = path.join(root, "mixed")
            const file = path.join(dataDirectory, "items.jsonl")
            yield* fs.makeDirectory(dataDirectory, { recursive: true })
            yield* fs.writeFileString(file, `${v1}${v2}`)
            const open = Effect.map(
              Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
              (stores) => Context.get(stores, ReviewItemStore)
            )
            const imported = [
              "kg-answer:freeze:1 import sourceRefs[1].quote",
              "kg-answer:freeze:2 current Synthetic answer without sources",
              "question:freeze:1 import sourceRefs[1].quote,facts[0].sourceRefs[1].quote",
              "kg-answer:freeze:3 current Synthetic answer written as v2",
              "question:freeze:2 current Keep the second synthetic date?"
            ]

            const first = yield* open
            const listed = yield* first.list
            expect(summaryOf(listed)).toStrictEqual(imported)
            const reopened = yield* open
            const relisted = yield* reopened.list
            expect(summaryOf(relisted)).toStrictEqual(imported)
            const afterRead = yield* fs.readFileString(file)
            expect(afterRead).toBe(`${v1}${v2}`)

            const replay = yield* reopened.upsert(A.filter(listed, isCurrentReviewItem))
            expect(replay).toStrictEqual([])
            const held = yield* reopened.upsert([repaired])
            expect(held).toStrictEqual(["kg-answer:freeze:1"])
            const heldLines = yield* lineCount(file)
            expect(heldLines).toBe(5)

            yield* reopened.repair([repaired])
            yield* reopened.repair([repaired])
            yield* reopened.upsert([item("kg-answer:freeze:4", "Synthetic answer after the import.")])
            const appendedLines = yield* lineCount(file)
            expect(appendedLines).toBe(7)

            const afterAppend = yield* open
            const appended = yield* afterAppend.list
            expect(summaryOf(appended)).toStrictEqual([
              "kg-answer:freeze:1 current Synthetic answer",
              ...A.drop(imported, 1),
              "kg-answer:freeze:4 current Synthetic answer after the import."
            ])
            const text = yield* fs.readFileString(file)
            const v1Digest = yield* sha256Of(Str.slice(0, v1.length)(text))
            const v2Digest = yield* sha256Of(Str.slice(v1.length, v1.length + v2.length)(text))
            expect([v1Digest, v2Digest]).toStrictEqual([V1_DIGEST, V2_DIGEST])
            expect(A.every(A.drop(nonEmptyLines(text), 5), Str.startsWith('{"format":"review-item/v2","item":'))).toBe(
              true
            )
          })
        )
    )
  }
)

describe("review-item/v2 line properties", () => {
  const equivalent = S.toEquivalence(ReviewItem)
  it.effect.prop(
    "every generated current item is written as a v2 line and reads back as the same current item",
    [Arbitrary.schema(ReviewItem)],
    ([value]) =>
      Effect.gen(function* () {
        const line = yield* S.encodeEffect(itemLine)(value)
        const decoded = yield* S.decodeEffect(itemLine)(line)
        assertTrue(isCurrentReviewItem(decoded) && equivalent(decoded, value))
      }),
    { arbitrary: fcRuns(50) }
  )
})
