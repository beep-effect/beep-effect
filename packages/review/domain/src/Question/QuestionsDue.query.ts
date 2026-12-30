import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { LocalDateFromString } from "@beep/schema/LocalDate"

import { isQuestionDue } from "./AnswerQuestion.rules.ts"
import { AnswerStreamMismatch } from "./AnswerStreamMismatch.rejection.ts"
import { makeCurrentAnswers } from "./CurrentAnswers.query.ts"

/** Select due questions from authorized candidates in their original order.
 * @category queries
 */
export class QuestionsDue extends Domain.Query("QuestionsDue", {
  input: { today: LocalDateFromString, itemIds: S.Array(S.NonEmptyString) },
  success: S.Array(S.NonEmptyString),
  rejects: [AnswerStreamMismatch]
}) {}

/** Read each question directly from its aggregate without a projection delay.
 * @category layers
 */
export const QuestionsDueLive = QuestionsDue.toLayer(
  Effect.gen(function* () {
    const read = yield* makeCurrentAnswers
    return ({ today, itemIds }) =>
      Effect.map(read({ itemIds }), (answers) =>
        A.filter(itemIds, (id) => isQuestionDue(today)(O.map(HashMap.get(answers, id), (row) => row.answer)))
      )
  })
)
