import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { LocalDateFromString } from "@beep/schema/LocalDate"

import { isQuestionDue } from "./AnswerQuestion.rules.ts"
import { Question } from "./Question.aggregate.ts"

/** Select due questions from authorized candidates in their original order.
 * @category queries
 */
export class QuestionsDue extends Domain.Query("QuestionsDue", {
  input: { today: LocalDateFromString, itemIds: S.Array(S.NonEmptyString) },
  success: S.Array(S.NonEmptyString)
}) {}

/** Read each question directly from its aggregate without a projection delay.
 * @category layers
 */
export const QuestionsDueLive = QuestionsDue.toLayer(
  Effect.gen(function* () {
    const client = yield* Question
    return ({ today, itemIds }) =>
      Effect.filter(A.dedupe(itemIds), (itemId) =>
        Effect.map(client.get(Question.ref(itemId)), ({ latest }) =>
          isQuestionDue(today)(O.map(latest, (row) => row.answer))
        )
      ).pipe(
        Effect.map((ids) => {
          const due = HashSet.fromIterable(ids)
          return A.filter(itemIds, (id) => HashSet.has(due, id))
        })
      )
  })
)
