import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { QuestionsDue } from "@beep/review-domain/Question/QuestionsDue.query"
import { readAnswerSnapshot } from "@beep/review-host"

const day = S.decodeEffect(O.getOrThrow(O.fromUndefinedOr(QuestionsDue.definition.input)).today)
const read = Effect.fn("test.readAnswers")(function* (text: string, date = "2028-02-29") {
  const today = yield* day(date)
  return yield* readAnswerSnapshot({ text, today, itemIds: ["q", "other", "q", "new"] })
})
const decision =
  '{"itemId":"q","revision":8,"recordedAt":100,"state":"decided","optionId":"move-date","note":"café\\nnext"}'
const pending = '{"itemId":"q","revision":2,"recordedAt":100,"state":"pending-on-client","resurfaceOn":"2028-02-29"}'
const withdrawn = '{"itemId":"other","revision":1,"recordedAt":50,"state":"withdrawn"}'
const reminder = '{"itemId":"q","revision":9,"recordedAt":80,"state":"keep-reminding"}'

it.effect("replays interleaved answers without dropping duplicates or promoting an older time", () =>
  Effect.gen(function* () {
    const text = `${decision}\r\n \r\n${withdrawn}\n${decision}\n${pending}\n${reminder}\n`
    const before = yield* read(text, "2028-02-28")
    const due = yield* read(text)
    expect(before.due).toEqual(["new"])
    expect(due.due).toEqual(["q", "q", "new"])
    expect(due.unfinished).toEqual(O.none())
    expect(A.map(due.log, (event) => event.revision)).toEqual([8, 1, 8, 2, 9])
    expect(A.head(due.log)).toMatchObject(O.some({ answer: { note: O.some("café\nnext") } }))
    expect(due.questions).toMatchObject([
      { itemId: "q", state: { maximum: 9, latest: O.some({ revision: 2, answer: { state: "pending-on-client" } }) } },
      { itemId: "other", state: { maximum: 1 } },
      { itemId: "new", state: { maximum: 0, latest: O.none() } }
    ])
  })
)

it.effect("distinguishes an empty log from an unfinished final line", () =>
  Effect.gen(function* () {
    const empty = yield* read("")
    expect(empty.unfinished).toEqual(O.none())
    expect(empty.due).toEqual(["q", "other", "q", "new"])
    for (const tail of [pending, "{", " "]) {
      const result = yield* read(`${decision}\n\n${tail}`)
      expect(result.unfinished).toEqual(O.some(3))
      expect(result.log).toHaveLength(1)
      expect(result.due).toEqual(["other", "new"])
    }
  })
)

it.effect("refuses a malformed complete line at its physical position without exposing the note", () =>
  Effect.gen(function* () {
    for (const bad of [
      "{",
      "{}",
      '{"state":"withdrawn","itemId":"q","revision":0,"recordedAt":1,"note":"private"}',
      '{"state":"decided","itemId":"q","revision":1,"recordedAt":1}'
    ]) {
      const error = yield* Effect.flip(read(`\n${decision}\r\n \n${bad}\n${pending}\n`))
      expect(error).toMatchObject({ _tag: "AnswerReplayError", line: 4, reason: "InvalidRow" })
      expect(String(error)).not.toContain("private")
    }
  })
)

it.effect("isolates snapshots that reuse a line number for different answers to the same question", () =>
  Effect.gen(function* () {
    const [first, second] = yield* Effect.all([read(`${decision}\n`), read(`${pending}\n`)], { concurrency: 2 })
    expect(first.due).toEqual(["other", "new"])
    expect(second.due).toEqual(["q", "other", "q", "new"])
    expect(second.questions[0]).toMatchObject({ itemId: "q", state: { maximum: 2 } })
  })
)
