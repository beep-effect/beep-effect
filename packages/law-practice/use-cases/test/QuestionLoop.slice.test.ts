import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as S from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"

import { ReviewItem } from "@beep/law-practice-domain/values/ReviewItem"
import type { QuestionReviewItem } from "@beep/law-practice-use-cases/QuestionQueue"
import {
  DigestSelection,
  QuestionNotFoundError,
  QuestionQueue,
  QuestionQueueLive,
  RecordAnswerInput,
  UnknownQuestionOptionError
} from "@beep/law-practice-use-cases/QuestionQueue"
import { AnswerLogMemory } from "@beep/law-practice-use-cases/test"
import { LocalDate } from "@beep/schema/LocalDate"
import { it } from "@beep/test-runner"

const T_ASKED = 1_760_400_000_000
const MINUTE = 60_000
const date = (year: number, month: number, day: number) => LocalDate.make({ year, month, day })
const SEEDED_EVENT = "evt-seeded"

const TestLayer = QuestionQueueLive.pipe(Layer.provide(AnswerLogMemory))
const question = (itemId: string) =>
  S.decodeEffect(ReviewItem.cases.question)({
    kind: "question",
    itemId,
    text: "Is the response date November 2 or October 2?",
    sourceRefs: [],
    facts: [{ text: "The office action was mailed on 2026-08-02.", sourceRefs: [] }],
    options: [
      { optionId: "keep-date", label: "Keep October 2" },
      {
        optionId: "move-to-2026-11-02",
        label: "Move the response date to November 2",
        write: { kind: "calendar-date", title: "Response due", dueOn: "2026-11-02", eventId: SEEDED_EVENT }
      },
      {
        optionId: "add-reminder",
        label: "Add a reminder for October 20",
        write: { kind: "calendar-date", title: "Check with the client", dueOn: "2026-10-20" }
      }
    ]
  })

const answerAt = Effect.fnUntraced(function* (at: number, item: QuestionReviewItem, answer: RecordAnswerInput) {
  yield* TestClock.setTime(at)
  return yield* (yield* QuestionQueue).recordAnswer({ item, answer })
})

const digestOn = Effect.fnUntraced(function* (today: LocalDate, items: ReadonlyArray<QuestionReviewItem>) {
  const digest1 = yield* (yield* QuestionQueue).digest(DigestSelection.make({ today, items }))
  return A.map(digest1, ({ itemId }) => itemId)
})

const decided = (itemId: string, optionId: string) => RecordAnswerInput.cases.decided.make({ itemId, optionId })

describe("@beep/law-practice-use-cases question loop slice", () => {
  it.layer(TestLayer, { timeout: "10 seconds" })("first vertical slice", (it) => {
    it.effect(
      "raises, digests, defers and decides one question",
      Effect.fnUntraced(function* () {
        const item = yield* question("question:slice:1")

        const digestOn2 = yield* digestOn(date(2026, 10, 14), [item])
        expect(digestOn2, "raised: no answer yet, so the digest selects it").toStrictEqual([item.itemId])

        const pending = yield* answerAt(
          T_ASKED,
          item,
          RecordAnswerInput.cases["pending-on-client"].make({ itemId: item.itemId, resurfaceOn: date(2026, 10, 20) })
        )
        expect(pending.revision).toBe(1)
        const digestOn3 = yield* digestOn(date(2026, 10, 19), [item])
        expect(
          digestOn3,
          "pending on the client until October 20: skipped before, selected on and after"
        ).toStrictEqual([])
        const digestOn4 = yield* digestOn(date(2026, 10, 20), [item])
        expect(digestOn4).toStrictEqual([item.itemId])
        const digestOn5 = yield* digestOn(date(2026, 10, 21), [item])
        expect(digestOn5).toStrictEqual([item.itemId])

        const decision = yield* answerAt(T_ASKED + MINUTE, item, decided(item.itemId, "move-to-2026-11-02"))
        expect(decision.revision).toBe(2)
        const digestOn6 = yield* digestOn(date(2026, 10, 21), [item])
        expect(digestOn6, "decided on the option that moves the date: it leaves the digest").toStrictEqual([])
      })
    )
  })

  it.layer(TestLayer, { timeout: "10 seconds" })("answer validation", (it) => {
    it.effect(
      "rejects an unknown option and an answer for another question without appending",
      Effect.fnUntraced(function* () {
        const queue = yield* QuestionQueue
        const item = yield* question("question:validation:1")

        const unknownOption = yield* Effect.flip(answerAt(T_ASKED, item, decided(item.itemId, "no-such-option")))
        const otherQuestion = yield* Effect.flip(
          answerAt(T_ASKED, item, RecordAnswerInput.cases["keep-reminding"].make({ itemId: "question:other" }))
        )

        const wrongItemAndOption = yield* Effect.flip(
          answerAt(T_ASKED, item, decided("question:other", "no-such-option"))
        )
        expect(wrongItemAndOption).toMatchObject({ _tag: "QuestionNotFoundError", itemId: "question:other" })
        expect(S.is(UnknownQuestionOptionError)(unknownOption)).toBe(true)
        expect(
          S.is(UnknownQuestionOptionError)(unknownOption) && [unknownOption.itemId, unknownOption.optionId]
        ).toStrictEqual([item.itemId, "no-such-option"])
        expect(S.is(QuestionNotFoundError)(otherQuestion) && otherQuestion.itemId).toBe("question:other")
        const readLog9 = yield* queue.readLog
        expect(readLog9).toStrictEqual([])
      })
    )
  })

  it.layer(TestLayer, { timeout: "10 seconds" })("digest states", (it) => {
    it.effect(
      "keeps keep-reminding answers and drops withdrawn and decided ones",
      Effect.fnUntraced(function* () {
        const queue = yield* QuestionQueue
        const reminding = yield* question("question:digest:reminding")
        const withdrawn = yield* question("question:digest:withdrawn")
        const keep = yield* question("question:digest:keep")
        const unanswered = yield* question("question:digest:unanswered")
        const items = [reminding, withdrawn, keep, unanswered]

        yield* answerAt(
          T_ASKED,
          reminding,
          RecordAnswerInput.cases["keep-reminding"].make({ itemId: reminding.itemId })
        )
        yield* answerAt(T_ASKED, withdrawn, RecordAnswerInput.cases.withdrawn.make({ itemId: withdrawn.itemId }))
        yield* answerAt(T_ASKED, keep, decided(keep.itemId, "keep-date"))

        const digestOn10 = yield* digestOn(date(2026, 10, 14), items)
        expect(digestOn10).toStrictEqual([reminding.itemId, unanswered.itemId])
        const currentAnswers11 = yield* queue.currentAnswers(items)
        expect(HashMap.size(currentAnswers11)).toBe(3)

        const revised = yield* answerAt(
          T_ASKED + MINUTE,
          withdrawn,
          RecordAnswerInput.cases["keep-reminding"].make({ itemId: withdrawn.itemId })
        )
        expect(revised.revision, "a later answer revises an earlier one: withdrawn, then keep reminding").toBe(2)
        const digestOn12 = yield* digestOn(date(2026, 10, 14), items)
        expect(digestOn12).toStrictEqual([reminding.itemId, withdrawn.itemId, unanswered.itemId])
      })
    )
  })
})
