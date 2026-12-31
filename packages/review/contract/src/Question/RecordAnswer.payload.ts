import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { AnswerState, CalendarDate, QuestionOptionId } from "@beep/shared-domain"

export { QuestionOptionId }

const fields = {
  itemId: S.NonEmptyString,
  note: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))
}

/** Submit one answer without allocating a revision or recording time.
 *
 * **Example** (Return a question to the daily digest)
 *
 * ```ts
 * import { RecordAnswer } from "@beep/review-contract"
 *
 * const reminder = RecordAnswer.cases["keep-reminding"].make({ itemId: "question-1" })
 * ```
 *
 * @category payloads
 */
export const RecordAnswer = AnswerState.toTaggedUnion("state")({
  decided: { ...fields, optionId: QuestionOptionId },
  "pending-on-client": { ...fields, resurfaceOn: CalendarDate },
  "keep-reminding": fields,
  withdrawn: fields
}).pipe(S.toTaggedUnion("state"))
