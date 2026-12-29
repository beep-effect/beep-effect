import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"

const AnswerState = LiteralKit(["decided", "pending-on-client", "keep-reminding", "withdrawn"])
const fields = {
  itemId: S.NonEmptyString,
  note: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))
}

/** Stable lowercase identifier scoped to one question.
 * @category identifiers
 */
export const QuestionOptionId = S.NonEmptyString.check(S.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u))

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
  "pending-on-client": { ...fields, resurfaceOn: LocalDateFromString },
  "keep-reminding": fields,
  withdrawn: fields
}).pipe(S.toTaggedUnion("state"))
