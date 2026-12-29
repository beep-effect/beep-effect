import * as A from "effect/Array"
import { constFalse, constTrue } from "effect/Function"
import * as O from "effect/Option"
import * as R from "effect/Result"

import { RecordAnswer } from "@beep/review-contract"
import type { LocalDate } from "@beep/schema/LocalDate"
import { isAfter } from "@beep/schema/LocalDate"

import { QuestionNotFound } from "./QuestionNotFound.rejection.ts"
import { UnknownQuestionOption } from "./UnknownQuestionOption.rejection.ts"

/** Use only the options on the question the host authorized.
 * @category rules
 */
export const validateAnswer =
  (question: { readonly itemId: string; readonly options: ReadonlyArray<string> }) =>
  (answer: typeof RecordAnswer.Type): R.Result<typeof RecordAnswer.Type, QuestionNotFound | UnknownQuestionOption> => {
    const { itemId } = answer
    if (itemId !== question.itemId) return R.fail(QuestionNotFound.make({ itemId }))
    if (RecordAnswer.guards.decided(answer) && !A.contains(question.options, answer.optionId))
      return R.fail(UnknownQuestionOption.make({ itemId, optionId: answer.optionId }))
    return R.succeed(answer)
  }

/** Show an unanswered question immediately and a deferred one from its return day.
 * @category rules
 */
export const isQuestionDue = (today: LocalDate) => (current: O.Option<typeof RecordAnswer.Type>) =>
  O.match(current, {
    onNone: constTrue,
    onSome: RecordAnswer.match({
      decided: constFalse,
      withdrawn: constFalse,
      "keep-reminding": constTrue,
      "pending-on-client": ({ resurfaceOn }) => !isAfter(resurfaceOn, today)
    })
  })
