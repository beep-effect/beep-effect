import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

/** No larger revision can round-trip through the answer log.
 * @category rejections
 */
export class AnswerRevisionExhausted extends Domain.Rejection("AnswerRevisionExhausted", {
  itemId: S.NonEmptyString
}) {}
