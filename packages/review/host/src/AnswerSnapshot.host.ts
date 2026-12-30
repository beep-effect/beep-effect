import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"
import { streamOf } from "@alchemy.run/domain/Aggregate"
import type * as Query from "@alchemy.run/domain/Query"

import { Line } from "@beep/jsonl/Line"
import { AnswerRecorded, Question, Review, ReviewMemory } from "@beep/review-domain"
import { RecordedAnswer } from "@beep/review-domain/Question/Question.state"
import type { QuestionsDue } from "@beep/review-domain/Question/QuestionsDue.query"

class AnswerApi extends Domain.Api("AnswerApi", {
  model: Review,
  commands: [],
  queries: ["QuestionsDue"],
  streams: [],
  views: []
}) {}

/** Identify the failing physical line without including answer text.
 *
 * **Example** (Locate an invalid row)
 *
 * ```ts
 * import { AnswerReplayError } from "@beep/review-host"
 *
 * const invalid = AnswerReplayError.make({ line: 3, reason: "InvalidRow" })
 * ```
 *
 * @category errors
 */
export class AnswerReplayError extends S.TaggedError<AnswerReplayError, { readonly brand: unique symbol }>()(
  "AnswerReplayError",
  {
    line: S.Int.check(S.isGreaterThan(0)),
    reason: S.Literals(["InvalidRow", "ReceiptChanged"])
  }
) {}

const { answer, recordedAt, revision } = RecordedAnswer.fields
const decodeAnswer = S.decodeUnknownEffect(answer)
const decodeStamp = S.decodeUnknownEffect(S.Struct({ recordedAt, revision }))
const decodeJson = S.decodeEffect(S.fromJsonString(S.Unknown))
const sameEvents = S.toEquivalence(S.Array(AnswerRecorded))

const decodeRow = Effect.fn("ReviewHost.decodeAnswerRow")(function* (text: string) {
  const value = yield* decodeJson(text)
  const stamp = yield* decodeStamp(value)
  const submitted = yield* decodeAnswer(value)
  return AnswerRecorded.make({ ...stamp, answer: submitted })
})

const replay = Effect.fn("ReviewHost.replayAnswers")(function* (text: string) {
  const client = yield* Question
  const log = A.empty<AnswerRecorded>()
  let versions = HashMap.empty<string, number>()
  let unfinished = O.none<number>()
  for (const [index, slice] of Line.split(text).entries()) {
    const line = index + 1
    if (!slice.terminated) {
      unfinished = O.some(line)
      break
    }
    if (Line.isBlank(slice)) continue
    const event = yield* decodeRow(slice.text).pipe(
      Effect.mapError(() => AnswerReplayError.make({ line, reason: "InvalidRow" }))
    )
    const { itemId } = event.answer
    const ref = Question.ref(itemId)
    const expectedVersion = O.getOrElse(HashMap.get(versions, itemId), () => 0)
    const receipt = yield* client.import(ref, [event], { commandId: `answer-import:${line}`, expectedVersion })
    if (
      receipt.stream !== streamOf(ref) ||
      receipt.version !== expectedVersion + 1 ||
      !sameEvents(receipt.events, [event])
    )
      return yield* AnswerReplayError.make({ line, reason: "ReceiptChanged" })
    versions = HashMap.set(versions, itemId, receipt.version)
    log.push(event)
  }
  return { log, unfinished }
})

const snapshot = Effect.fn("ReviewHost.answerSnapshot")(function* (
  input: Query.InputOf<typeof QuestionsDue> & { readonly text: string }
) {
  const history = yield* replay(input.text)
  const api = yield* AnswerApi.clientInProcess
  const due = yield* api.QuestionsDue({ today: input.today, itemIds: input.itemIds })
  const client = yield* Question
  const questions = yield* Effect.forEach(
    A.dedupe(input.itemIds),
    Effect.fn(function* (itemId) {
      const state = yield* client.get(Question.ref(itemId))
      return { itemId, state }
    }),
    { concurrency: 1 }
  )
  return { ...history, due, questions }
})

/** Replay complete lines of decoded answer log text in a private Review model.
 *
 * **Gotchas**
 *
 * An unfinished line is still being written. Only a snapshot without one
 * describes a complete source. The returned log contains every answer.
 * Candidate IDs constrain only the digest and question states.
 *
 * **Example** (Compare a frozen answer log)
 *
 * ```ts
 * import { readAnswerSnapshot } from "@beep/review-host"
 *
 * const compare = (input: Parameters<typeof readAnswerSnapshot>[0]) => readAnswerSnapshot(input)
 * ```
 *
 * @category migration
 */
export const readAnswerSnapshot = (input: Parameters<typeof snapshot>[0]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const services = yield* Layer.build(Layer.fresh(ReviewMemory))
      return yield* Effect.provide(snapshot(input), services)
    })
  )
