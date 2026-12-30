import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

/** The submitted item differs from the question authorized for this operation.
 * @category rejections
 */
export class QuestionNotFound extends Domain.Rejection("QuestionNotFound", { itemId: S.NonEmptyString }) {}
