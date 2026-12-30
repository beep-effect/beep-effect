import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { AnswerQuestion, Question, ReviewMemory } from "@beep/review-domain"
import { RecordedAnswer } from "@beep/review-domain/Question/Question.state"
import { encodeLegacyAnswer } from "@beep/review-host"

const decode = S.decodeUnknownEffect(RecordedAnswer.fields.answer)
const parse = S.decodeEffect(S.fromJsonString(S.Json))

it.layer(ReviewMemory)("Legacy answer export", (it) => {
  it.effect("exports new decisions in commit order without leaking event tags or splitting notes", () =>
    Effect.gen(function* () {
      const client = yield* Question
      const question = { itemId: "q", options: ["keep", "move"] }
      const rows = [
        { state: "decided", optionId: "move", note: "café\r\nnext" },
        { state: "pending-on-client", resurfaceOn: "2028-02-29" },
        { state: "keep-reminding" },
        { state: "withdrawn" }
      ]
      for (const [index, fields] of rows.entries()) {
        const recordedAt = 100 - index
        const input = { itemId: question.itemId, ...fields }
        const answer = yield* decode(input)
        const receipt = yield* client.send(AnswerQuestion.make({ question, answer, recordedAt }))
        const line = yield* encodeLegacyAnswer(A.getUnsafe(receipt.events, 0))
        expect(line).not.toMatch(/[\r\n]/u)
        const actual = yield* parse(line)
        expect(actual).toStrictEqual({ ...input, recordedAt, revision: index + 1 })
      }
    })
  )
})

it.effect("refuses invalid revisions and timestamps before emitting a row", () =>
  Effect.gen(function* () {
    const answer = yield* decode({ itemId: "q", state: "withdrawn" })
    yield* Effect.flip(encodeLegacyAnswer({ answer, revision: 0, recordedAt: 10 }))
    yield* Effect.flip(encodeLegacyAnswer({ answer, revision: 1, recordedAt: 0.5 }))
  })
)
