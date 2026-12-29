import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as Num from "effect/Number"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { EpochMillis, QuestionOptionId, RecordAnswer } from "@beep/review-contract"

import { validateAnswer } from "../AnswerQuestion.rules.ts"
import { AnswerRevisionExhausted } from "../AnswerRevisionExhausted.rejection.ts"
import type { State } from "../Question.state.ts"
import { QuestionNotFound } from "../QuestionNotFound.rejection.ts"
import { UnknownQuestionOption } from "../UnknownQuestionOption.rejection.ts"
import * as AnswerRecorded from "../events/AnswerRecorded.event.ts"

const ids = S.Array(QuestionOptionId)
const options = S.Union([
  ids.check(S.isMinLength(2), S.isMaxLength(4)),
  ids.check(S.isMinLength(5), S.isMaxLength(5))
]).check(
  S.makeFilter((choices) => A.length(A.dedupe(choices)) === A.length(choices), {
    message: "Expected distinct question options."
  })
)

/** The trusted host supplies the authorized question and clock. Only the answer comes from the submitter.
 * @category commands
 */
export class Command extends Domain.Command("AnswerQuestion", {
  input: { question: S.Struct({ itemId: S.NonEmptyString, options }), answer: RecordAnswer, recordedAt: EpochMillis },
  events: [AnswerRecorded.Event],
  rejects: [QuestionNotFound, UnknownQuestionOption, AnswerRevisionExhausted]
}) {}

type Outcome = AnswerRecorded.Event[] | QuestionNotFound | UnknownQuestionOption | AnswerRevisionExhausted

/** Check question identity and choice before allocating an item revision.
 * @category commands
 */
export const decide: {
  (command: Command): (state: typeof State.Type) => Outcome
  (state: typeof State.Type, command: Command): Outcome
} = dual(2, (state: typeof State.Type, { question, answer, recordedAt }: Command) => {
  const checked = validateAnswer(question)(answer)
  if (R.isFailure(checked)) return checked.failure
  if (state.maximum >= 9007199254740991) return AnswerRevisionExhausted.make({ itemId: answer.itemId })
  return [AnswerRecorded.Event.make({ answer, recordedAt, revision: Num.increment(state.maximum) })]
})
