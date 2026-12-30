import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { LocalDateFromString } from "@beep/schema/LocalDate"

import { QuestionOptionId } from "../Question/RecordAnswer.payload.ts"

const ids = S.Array(QuestionOptionId)

/** Two to five distinct identifiers from the authorized question.
 *
 * **Gotchas**
 *
 * Keep the five-choice case separate so Alchemy can explore each bounded array length.
 *
 * @category values
 */
export const QuestionOptionIds = S.Union([
  ids.check(S.isMinLength(2), S.isMaxLength(4)),
  ids.check(S.isMinLength(5), S.isMaxLength(5))
]).check(
  S.makeFilter((choices) => A.length(A.dedupe(choices)) === A.length(choices), {
    message: "Expected distinct question options."
  })
)

/** Propose a calendar event creation or an update to the named provisional event.
 * @category values
 */
export const OptionWrite = S.Struct({
  kind: S.Literal("calendar-date"),
  title: S.NonEmptyString,
  dueOn: LocalDateFromString,
  eventId: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))
})

/** An answer label and its optional proposal. A choice alone never authorizes a write.
 * @category values
 */
export const QuestionOption = S.Struct({
  optionId: QuestionOptionId,
  label: S.NonEmptyString,
  write: OptionWrite.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))
})

const validIds = S.is(QuestionOptionIds)

/** Preserve display order and enforce the same option identities as AnswerQuestion.
 *
 * **Example** (Offer two choices)
 *
 * ```ts
 * import { QuestionOptions } from "@beep/review-contract"
 * import * as S from "effect/Schema"
 *
 * const options = S.decodeUnknownEffect(QuestionOptions)([
 *   { optionId: "keep", label: "Keep the date" },
 *   { optionId: "remove", label: "Remove the date" }
 * ])
 * ```
 *
 * @category values
 */
export const QuestionOptions = S.Array(QuestionOption).check(
  S.makeFilter((choices) => validIds(A.map(choices, (choice) => choice.optionId)), {
    message: "Expected two to five distinct question options."
  })
)
