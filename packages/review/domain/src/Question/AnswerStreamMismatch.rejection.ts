import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

/** Identify the requested stream without revealing the misplaced answer or its owner.
 * @category rejections
 */
export class AnswerStreamMismatch extends Domain.Rejection("AnswerStreamMismatch", { itemId: S.NonEmptyString }) {}
