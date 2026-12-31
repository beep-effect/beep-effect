/**
 * Question queue implementation over the append-only answer log.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as Layer from "effect/Layer"
import * as Match from "effect/Match"
import * as Semaphore from "effect/Semaphore"

import { AnswerRow } from "@beep/law-practice-domain"
import { isQuestionDue, validateAnswer } from "@beep/review-domain/Question/AnswerQuestion.rules"

import { latestRowByItem, nextItemRevision } from "../internal/latestVerdict.ts"
import { QuestionNotFoundError, UnknownQuestionOptionError } from "./QuestionQueue.errors.ts"
import type { AnswerLogShape, QuestionQueueShape } from "./QuestionQueue.ports.ts"
import { AnswerLog, QuestionQueue } from "./QuestionQueue.ports.ts"
import type { DigestSelection, QuestionReviewItem } from "./QuestionQueue.schemas.ts"
import { RecordAnswerInput } from "./QuestionQueue.schemas.ts"

const answerRow = (answer: RecordAnswerInput, revision: number, recordedAt: DateTime.Utc): AnswerRow =>
  RecordAnswerInput.match(answer, {
    decided: (submitted) => AnswerRow.cases.decided.make({ ...submitted, revision, recordedAt }),
    "pending-on-client": (submitted) =>
      AnswerRow.cases["pending-on-client"].make({ ...submitted, revision, recordedAt }),
    "keep-reminding": (submitted) => AnswerRow.cases["keep-reminding"].make({ ...submitted, revision, recordedAt }),
    withdrawn: (submitted) => AnswerRow.cases.withdrawn.make({ ...submitted, revision, recordedAt })
  })

const ensureAnswers = (item: QuestionReviewItem, answer: RecordAnswerInput) => {
  const options = A.map(item.options, ({ optionId }) => optionId)
  return Effect.fromResult(validateAnswer({ itemId: item.itemId, options })(answer)).pipe(
    Effect.mapError((failure) =>
      Match.valueTags(failure, {
        QuestionNotFound: ({ itemId }) => QuestionNotFoundError.make({ itemId }),
        UnknownQuestionOption: ({ itemId, optionId }) => UnknownQuestionOptionError.make({ itemId, optionId })
      })
    )
  )
}

const makeQuestionQueue = (log: AnswerLogShape, writeLock: Semaphore.Semaphore): QuestionQueueShape => {
  const currentAnswers = Effect.fn("QuestionQueue.currentAnswers")(function* (
    items: ReadonlyArray<QuestionReviewItem>
  ) {
    const asked = HashSet.fromIterable(A.map(items, ({ itemId }) => itemId))
    const rows1 = yield* log.rows
    return latestRowByItem(A.filter(rows1, ({ itemId }) => HashSet.has(asked, itemId)))
  })

  const digest = Effect.fn("QuestionQueue.digest")(function* (selection: DigestSelection) {
    const answers = yield* currentAnswers(selection.items)
    const due = isQuestionDue(selection.today)
    return A.filter(selection.items, (item) => due(HashMap.get(answers, item.itemId)))
  })

  const recordAnswer = Effect.fn("QuestionQueue.recordAnswer")(function* (input: {
    readonly item: QuestionReviewItem
    readonly answer: RecordAnswerInput
  }) {
    yield* ensureAnswers(input.item, input.answer)
    const rows = yield* log.rows
    const revision = yield* nextItemRevision(rows, input.item.itemId)
    const now1 = yield* DateTime.now
    const row = answerRow(input.answer, revision, now1)
    yield* log.appendIfCurrent?.(rows, row) ?? log.append(row)
    return row
  }, writeLock.withPermits(1))

  return QuestionQueue.of({
    currentAnswers,
    digest,
    readLog: log.rows.pipe(Effect.withSpan("QuestionQueue.readLog")),
    recordAnswer
  })
}

/**
 * Layer providing the question queue over whichever {@link AnswerLog} store
 * the caller supplies.
 *
 * **Details**
 *
 * Review validates answers and selects questions due for the digest. The queue
 * assigns revisions and reads timestamps from the `Clock` service. Each built queue records
 * answers one at a time. Provide `AnswerLogMemory` from
 * `@beep/law-practice-use-cases/test` in tests.
 *
 * **Example** (Record an answer against the in-memory store)
 *
 * ```ts
 * import { QuestionOption, ReviewItem } from "@beep/law-practice-domain"
 * import { QuestionQueue, QuestionQueueLive, RecordAnswerInput } from "@beep/law-practice-use-cases/QuestionQueue"
 * import { AnswerLogMemory } from "@beep/law-practice-use-cases/test"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 *
 * const program = Effect.gen(function* () {
 *   const queue = yield* QuestionQueue
 *   const item = ReviewItem.cases.question.make({
 *     itemId: "question:1",
 *     text: "Keep the current date?",
 *     sourceRefs: [],
 *     facts: [],
 *     options: [
 *       QuestionOption.make({ optionId: "keep-date", label: "Keep it" }),
 *       QuestionOption.make({ optionId: "move-date", label: "Move it" })
 *     ]
 *   })
 *   const row = yield* queue.recordAnswer({
 *     item,
 *     answer: RecordAnswerInput.cases["keep-reminding"].make({ itemId: "question:1" })
 *   })
 *   console.log(row.revision) // 1
 * }).pipe(Effect.provide(QuestionQueueLive.pipe(Layer.provide(AnswerLogMemory))))
 * ```
 *
 * @category layers
 */
export const QuestionQueueLive: Layer.Layer<QuestionQueue, never, AnswerLog> = Layer.effect(
  QuestionQueue,
  Effect.gen(function* () {
    const log = yield* AnswerLog
    const writeLock = yield* Semaphore.make(1)
    return makeQuestionQueue(log, writeLock)
  })
)
