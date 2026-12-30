import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { QuestionOptionIds, QuestionOptions } from "@beep/review-contract"

const keep = { optionId: "keep", label: "Keep the date" }
const write = { kind: "calendar-date", title: "Response due", dueOn: "2028-02-29" }
const create = { optionId: "create", label: "Add an event", write }
const update = { optionId: "move", label: "Move the event", write: { ...write, eventId: "event:1" } }
const decode = S.decodeUnknownEffect(QuestionOptions)
const encode = S.encodeEffect(QuestionOptions)

it.effect("preserves option order, absent writes and create versus update proposals", () =>
  Effect.gen(function* () {
    const options = [update, keep, create]
    const encoded = yield* Effect.flatMap(decode(options), encode)
    expect(encoded).toStrictEqual(options)
  })
)

it.effect("accepts exactly the option sets the command can receive", () =>
  Effect.gen(function* () {
    for (const count of A.range(0, 6)) {
      const options = A.map(A.take(["a", "b", "c", "d", "e", "f"], count), (optionId) => ({ ...keep, optionId }))
      const valid = count >= 2 && count <= 5
      expect(S.is(QuestionOptionIds)(A.map(options, (entry) => entry.optionId))).toBe(valid)
      const accepted = yield* Effect.isSuccess(decode(options))
      expect(accepted).toBe(valid)
    }
    yield* Effect.flip(decode([keep, { ...keep, label: "Duplicate" }]))
    expect(S.is(QuestionOptionIds)(["keep", "keep"])).toBe(false)
  })
)

it.effect("rejects malformed options and calendar proposals", () =>
  Effect.gen(function* () {
    for (const invalid of [
      { ...create, optionId: "Keep Date" },
      { ...create, label: "" },
      { ...create, write: null },
      ...A.map([{ kind: "other" }, { dueOn: "2027-02-29" }, { title: "" }, { eventId: "" }], (fields) => ({
        ...create,
        write: { ...write, ...fields }
      }))
    ]) {
      yield* Effect.flip(decode([keep, invalid]))
    }
  })
)
