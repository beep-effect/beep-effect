import { expect, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { RecordAnswer } from "@beep/review-contract"
import { AnswerQuestion, AnswerRecorded, Question, Review, ReviewMemory } from "@beep/review-domain"
import { CurrentAnswers } from "@beep/review-domain/Question/CurrentAnswers.query"
import { LocalDateFromString } from "@beep/schema/LocalDate"

class Digest extends Domain.Api("Digest", {
  model: Review,
  commands: [],
  queries: ["QuestionsDue", "CurrentAnswers"],
  streams: [],
  views: []
}) {}

const options = ["keep", "move"]
const question = { itemId: "q", options }
const command = (answer: typeof RecordAnswer.Type, recordedAt: number) =>
  AnswerQuestion.make({ answer, question, recordedAt })
const choice = (itemId: string, optionId: string) => RecordAnswer.cases.decided.make({ itemId, optionId })
const reminder = RecordAnswer.cases["keep-reminding"].make({ itemId: "q" })
const day = S.decodeUnknownEffect(LocalDateFromString)

it.effect("replays the original answer receipt without spending a revision on either retry", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const id = { commandId: "answer-1" }
    const first = yield* client.send(command(choice("q", "keep"), 100), id)
    expect(first.version).toBe(1)
    const replayed = yield* client.send(command(choice("q", "keep"), 100), id)
    expect(replayed).toEqual(first)
    const changed = command(choice("q", "move"), 100)
    const refused = yield* Effect.flip(client.send(changed, id))
    expect(refused).toMatchObject({ _tag: "CommandIdReused", ...id })
    const next = yield* client.send(changed, { commandId: "answer-2" })
    expect(next.version).toBe(2)
    expect(next.events).toMatchObject([{ revision: 2, answer: changed.answer }])
  })
)

it.effect("refuses mismatched items and choices without consuming a revision", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const missing = yield* Effect.flip(client.send(command(choice("other", "keep"), 100)))
    expect(missing._tag).toBe("QuestionNotFound")
    const unknown = yield* Effect.flip(client.send(command(choice("q", "other"), 100)))
    expect(unknown._tag).toBe("UnknownQuestionOption")
    const accepted = yield* client.send(command(reminder, 100))
    expect(accepted.events).toEqual([AnswerRecorded.make({ answer: reminder, recordedAt: 100, revision: 1 })])
  })
)
it.effect("preserves ties, time inversions and the maximum revision after import", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const ref = Question.ref("q")
    const decision = choice("q", "keep")
    const first = AnswerRecorded.make({ answer: reminder, recordedAt: 100, revision: 12 })
    const tied = AnswerRecorded.make({ answer: decision, recordedAt: 100, revision: 3 })
    yield* client.import(ref, [first, tied], { commandId: "history" })
    const backdated = yield* client.send(command(reminder, 50))
    expect(backdated.events).toMatchObject([{ revision: 13 }])
    const state = yield* client.get(ref)
    expect(state.latest).toEqual(O.some({ answer: decision, recordedAt: 100, revision: 3 }))
    const last = yield* client.send(command(reminder, 100))
    expect(last.events).toMatchObject([{ revision: 14 }])
    const current = yield* client.get(ref)
    expect(current.latest).toEqual(O.some({ answer: reminder, recordedAt: 100, revision: 14 }))
  })
)
it.effect("reads pending answers by return day and keeps repeated candidates in display order", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const digest = yield* Effect.provide(Digest.clientInProcess, services)
    const itemIds = ["z", "q", "a", "q"]
    const today = yield* day("2028-02-29")
    const before = yield* day("2028-02-28")
    const pending = RecordAnswer.cases["pending-on-client"].make({ itemId: "q", resurfaceOn: today })
    yield* client.send(command(pending, 200))
    const hidden = yield* digest.QuestionsDue({ today: before, itemIds })
    expect(hidden).toEqual(["z", "a"])
    const due = yield* digest.QuestionsDue({ today, itemIds })
    expect(due).toEqual(itemIds)
    yield* client.send(command(RecordAnswer.cases.withdrawn.make({ itemId: "q" }), 201))
    const withdrawn = yield* digest.QuestionsDue({ today, itemIds })
    expect(withdrawn).toEqual(["z", "a"])
  })
)
it.effect("refuses an answer past the last safe revision", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const last = AnswerRecorded.make({ answer: reminder, recordedAt: 100, revision: 9007199254740991 })
    yield* client.import(Question.ref("q"), [last], { commandId: "maximum" })
    const failure = yield* Effect.flip(client.send(command(reminder, 101)))
    expect(failure._tag).toBe("AnswerRevisionExhausted")
  })
)

it.effect("concurrent answers receive distinct revisions within one question", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const responses = yield* Effect.all(
      [client.send(command(reminder, 200)), client.send(command(choice("q", "move"), 100))],
      { concurrency: 2 }
    )
    expect(responses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ events: [expect.objectContaining({ revision: 1 })] }),
        expect.objectContaining({ events: [expect.objectContaining({ revision: 2 })] })
      ])
    )
    const state = yield* client.get(Question.ref("q"))
    expect(state.maximum).toBe(2)
    expect(state.latest).toMatchObject(O.some({ answer: reminder }))
  })
)

it.effect("rejects invalid choice sets before deciding", () =>
  Effect.gen(function* () {
    const decode = S.decodeUnknownEffect(AnswerQuestion)
    const input = { _tag: "AnswerQuestion", answer: { state: "keep-reminding", itemId: "q" }, recordedAt: 10 }
    yield* decode({ ...input, question })
    for (const choices of [["one"], ["one", "one"], ["a", "b", "c", "d", "e", "f"]]) {
      yield* Effect.flip(decode({ ...input, question: { itemId: "q", options: choices } }))
    }
  })
)

it.effect("returns only requested answers and resolves ties by append order regardless of revision", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const api = yield* Effect.provide(Digest.clientInProcess, services)
    const latest = RecordAnswer.cases.withdrawn.make({ itemId: "q" })
    yield* client.import(
      Question.ref("q"),
      [
        AnswerRecorded.make({ answer: reminder, recordedAt: 100, revision: 9 }),
        AnswerRecorded.make({ answer: latest, recordedAt: 100, revision: 2 }),
        AnswerRecorded.make({ answer: reminder, recordedAt: 50, revision: 10 })
      ],
      { commandId: "rows" }
    )
    yield* client.import(
      Question.ref("other"),
      [AnswerRecorded.make({ answer: choice("other", "keep"), recordedAt: 200, revision: 1 })],
      { commandId: "other" }
    )
    const result = yield* api.CurrentAnswers({ itemIds: ["q", "missing", "q"] })
    expect(HashMap.size(result)).toBe(1)
    expect(HashMap.get(result, "q")).toEqual(O.some({ answer: latest, recordedAt: 100, revision: 2 }))
    const empty = yield* api.CurrentAnswers({ itemIds: [] })
    expect(HashMap.isEmpty(empty)).toBe(true)
  })
)

it.effect("refuses mismatched imports before returning answers or digest membership", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const api = yield* Effect.provide(Digest.clientInProcess, services)
    const today = yield* day("2028-02-29")
    yield* client.import(
      Question.ref("q"),
      [AnswerRecorded.make({ answer: choice("private", "move"), recordedAt: 100, revision: 1 })],
      { commandId: "misplaced" }
    )
    const itemIds = ["q"]
    const answers = yield* Effect.flip(api.CurrentAnswers({ itemIds }))
    const digest = yield* Effect.flip(api.QuestionsDue({ itemIds, today }))
    for (const error of [answers, digest]) {
      expect(error).toMatchObject({ _tag: "AnswerStreamMismatch", itemId: "q" })
      expect(String(error)).not.toContain("private")
    }
  })
)

it.effect("round-trips deferred answers and optional notes through the current answers query", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(ReviewMemory)
    const client = Context.get(services, Question)
    const api = yield* Effect.provide(Digest.clientInProcess, services)
    const resurfaceOn = yield* day("2028-02-29")
    const pending = RecordAnswer.cases["pending-on-client"].make({
      itemId: "q",
      note: O.some("café\nnext"),
      resurfaceOn
    })
    yield* client.send(command(pending, 50))
    const other = choice("other", "move")
    yield* client.send(AnswerQuestion.make({ question: { itemId: "other", options }, answer: other, recordedAt: 90 }))
    const result = yield* api.CurrentAnswers({ itemIds: ["other", "q", "q"] })
    const schema = O.getOrThrow(O.fromUndefinedOr(CurrentAnswers.definition.success))
    const encoded = yield* S.encodeEffect(schema)(result)
    const decoded = yield* S.decodeEffect(schema)(encoded)
    expect(HashMap.size(decoded)).toBe(2)
    expect(HashMap.get(decoded, "q")).toEqual(O.some({ answer: pending, recordedAt: 50, revision: 1 }))
    expect(HashMap.get(decoded, "other")).toEqual(O.some({ answer: other, recordedAt: 90, revision: 1 }))
  })
)
