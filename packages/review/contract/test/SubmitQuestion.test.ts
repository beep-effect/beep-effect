import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { QuestionReceipt, ReviewSubmission, SubmissionUnavailable, SubmitQuestion } from "@beep/review-contract"

const decode = S.decodeUnknownEffect(SubmitQuestion)
const encode = S.encodeEffect(SubmitQuestion)
const keep = { optionId: "keep", label: "Keep" }
const move = {
  optionId: "move",
  label: "Move",
  write: { kind: "calendar-date", dueOn: "2028-02-29", title: "Response", eventId: "event:1" }
}
const source = { boxFileId: "0001", quote: { _tag: "Quote", exact: "Response" } }
const question = {
  kind: "question",
  itemId: "docket-intake:dates-differ:001",
  text: "Which date?",
  options: [move, keep],
  sourceRefs: [],
  facts: []
}

it.effect("distinguishes a held item from an unavailable receiver", () =>
  Effect.gen(function* () {
    const value = yield* decode(question)
    const submit = Effect.flatMap(ReviewSubmission, (receiver) => receiver.submit([value]))
    const receipt = yield* Effect.provideService(submit, ReviewSubmission, {
      submit: (questions) => {
        expect(questions).toEqual([value])
        return Effect.succeed(QuestionReceipt.make({ held: [value.itemId] }))
      }
    })
    expect(receipt.held).toEqual([question.itemId])
    const unavailable = yield* Effect.flip(
      Effect.provideService(submit, ReviewSubmission, {
        submit: () => Effect.fail(SubmissionUnavailable.make({}))
      })
    )
    expect(unavailable._tag).toBe("SubmissionUnavailable")
    yield* Effect.flip(S.decodeUnknownEffect(QuestionReceipt)({ held: [""] }))
  })
)

it.effect("keeps attribution and nested evidence separate from the producer's choice of order", () =>
  Effect.gen(function* () {
    const input = {
      ...question,
      label: "Docket intake",
      docket: "00001",
      conversationId: "thread:01",
      sourceRefs: [source],
      facts: [{ text: "Date proposed", sourceRefs: [{ ...source, page: 2 }] }]
    }
    const output = yield* Effect.flatMap(decode(input), encode)
    expect(output).toStrictEqual(input)
  })
)

it.effect("preserves omitted context and excludes answer and authority fields", () =>
  Effect.gen(function* () {
    const value = yield* decode({ ...question, revision: 99, authorized: true, answer: { optionId: "keep" } })
    expect(value.docket).toEqual(O.none())
    expect(value.conversationId).toEqual(O.none())
    const output = yield* encode(value)
    expect(output).toStrictEqual(question)
  })
)

it.effect("rejects incomplete questions and invalid nested evidence or options", () =>
  Effect.gen(function* () {
    for (const fields of [
      { kind: "draft-text" },
      { kind: undefined },
      { itemId: "" },
      { text: "" },
      { label: "" },
      { conversationId: null },
      { docket: "" },
      { facts: undefined },
      { sourceRefs: undefined },
      { options: [keep, keep] },
      { facts: [{ text: "Incomplete", sourceRefs: [{ ...source, quote: { _tag: "Quote", exact: "" } }] }] },
      { options: [keep, { ...move, write: { ...move.write, dueOn: "2027-02-29" } }] }
    ]) {
      yield* Effect.flip(decode({ ...question, ...fields }))
    }
  })
)
