import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import { RecordAnswer } from "@beep/review-contract"
import { isQuestionDue, validateAnswer } from "@beep/review-domain/Question/AnswerQuestion.rules"
import { LocalDateFromString } from "@beep/schema/LocalDate"

const day = S.decodeUnknownEffect(LocalDateFromString)
const itemId = "question:1"

it.effect("only a decided answer must name a choice offered by this question", () =>
  Effect.gen(function* () {
    const today = yield* day("2028-02-28")
    const due = isQuestionDue(today)
    const validate = validateAnswer({ itemId, options: ["keep-date", "move-date"] })
    const decision = RecordAnswer.cases.decided.make({ itemId, optionId: "keep-date" })
    const reminder = RecordAnswer.cases["keep-reminding"].make({ itemId })
    expect(validate(decision)).toEqual(R.succeed(decision))
    const unknown = validate(RecordAnswer.cases.decided.make({ itemId, optionId: "other" }))
    expect(unknown).toMatchObject({ failure: { _tag: "UnknownQuestionOption", itemId, optionId: "other" } })
    const differentNotePolicy = validate({ ...decision, optionId: "other", note: O.some("") })
    expect(differentNotePolicy).toMatchObject({ failure: { _tag: "UnknownQuestionOption", itemId, optionId: "other" } })
    for (const optionId of ["keep-date", "other"]) {
      const missing = validate(RecordAnswer.cases.decided.make({ itemId: "question:2", optionId }))
      expect(missing).toMatchObject({ failure: { _tag: "QuestionNotFound", itemId: "question:2" } })
    }
    expect(validate(reminder)).toEqual(R.succeed(reminder))
    expect(due(O.none())).toBe(true)
    expect(due(O.some(decision))).toBe(false)
    expect(due(O.some(reminder))).toBe(true)
    expect(due(O.some(RecordAnswer.cases.withdrawn.make({ itemId })))).toBe(false)
  })
)

it.effect("resurfaces pending questions on the return day and thereafter", () =>
  Effect.gen(function* () {
    const resurfaceOn = yield* day("2028-02-29")
    const pending = O.some(RecordAnswer.cases["pending-on-client"].make({ itemId, resurfaceOn }))
    const before = yield* day("2028-02-28")
    const after = yield* day("2028-03-01")
    expect(isQuestionDue(before)(pending)).toBe(false)
    expect(isQuestionDue(resurfaceOn)(pending)).toBe(true)
    expect(isQuestionDue(after)(pending)).toBe(true)
  })
)
