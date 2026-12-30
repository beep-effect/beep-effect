import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"
import type * as Query from "@alchemy.run/domain/Query"

import { AnswerStreamMismatch } from "./AnswerStreamMismatch.rejection.ts"
import { Question } from "./Question.aggregate.ts"
import { RecordedAnswer } from "./Question.state.ts"

/** Read the latest answer of each authorized question, omitting unanswered items.
 * @category queries
 */
export class CurrentAnswers extends Domain.Query("CurrentAnswers", {
  input: { itemIds: S.Array(S.NonEmptyString) },
  success: S.HashMap(S.NonEmptyString, RecordedAnswer),
  rejects: [AnswerStreamMismatch]
}) {}

/** Read each candidate stream once and refuse a latest answer from another question.
 *
 * **Gotchas**
 *
 * The host supplies authorized IDs. Each stream is current at the time of its read.
 * Concurrent writes may occur between streams.
 *
 * @category queries
 */
export const makeCurrentAnswers = Effect.gen(function* () {
  const client = yield* Question
  return Effect.fn("Review.currentAnswers")(function* ({ itemIds }: Query.InputOf<typeof CurrentAnswers>) {
    let answers = HashMap.empty<string, typeof RecordedAnswer.Type>()
    for (const itemId of A.dedupe(itemIds)) {
      const { latest } = yield* client.get(Question.ref(itemId))
      if (O.isNone(latest)) continue
      if (latest.value.answer.itemId !== itemId) return yield* AnswerStreamMismatch.make({ itemId })
      answers = HashMap.set(answers, itemId, latest.value)
    }
    return answers
  })
})

/** Serve current answers from question aggregates without waiting for a projection.
 * @category layers
 */
export const CurrentAnswersLive = CurrentAnswers.toLayer(makeCurrentAnswers)
