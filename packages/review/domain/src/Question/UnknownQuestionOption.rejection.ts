import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { QuestionOptionId } from "@beep/review-contract"

/** A decision names an option absent from this question.
 * @category rejections
 */
export class UnknownQuestionOption extends Domain.Rejection("UnknownQuestionOption", {
  itemId: S.NonEmptyString,
  optionId: QuestionOptionId
}) {}
