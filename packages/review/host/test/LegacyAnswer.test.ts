import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { AnswerQuestion, Question, ReviewMemory } from "@beep/review-domain"
import { RecordedAnswer } from "@beep/review-domain/Question/Question.state"
import { QuestionsDue } from "@beep/review-domain/Question/QuestionsDue.query"
import { encodeLegacyAnswer, readAnswerSnapshot } from "@beep/review-host"

const decode = S.decodeUnknownEffect(RecordedAnswer.fields.answer)
const parse = S.decodeEffect(S.fromJsonString(S.Json))
const day = S.decodeEffect(O.getOrThrow(O.fromUndefinedOr(QuestionsDue.definition.input)).today)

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
      const lines: Array<string> = []
      const events = []
      for (const [index, fields] of rows.entries()) {
        const recordedAt = 100 - index
        const input = { itemId: question.itemId, ...fields }
        const answer = yield* decode(input)
        const receipt = yield* client.send(AnswerQuestion.make({ question, answer, recordedAt }))
        const event = A.getUnsafe(receipt.events, 0)
        const line = yield* encodeLegacyAnswer(event)
        events.push(event)
        lines.push(line)
        expect(line).not.toMatch(/[\r\n]/u)
        const actual = yield* parse(line)
        expect(actual).toStrictEqual({ ...input, recordedAt, revision: index + 1 })
      }
      const snapshot = yield* readAnswerSnapshot({
        text: `${A.join(lines, "\n")}\n`,
        today: yield* day("2028-02-29"),
        itemIds: [question.itemId]
      })
      expect(snapshot.log).toEqual(events)
      expect(snapshot.unfinished).toEqual(O.none())
      expect(snapshot.questions).toMatchObject([
        { itemId: question.itemId, state: { maximum: 4, latest: O.some({ revision: 1 }) } }
      ])
      expect(snapshot.due).toEqual([])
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
