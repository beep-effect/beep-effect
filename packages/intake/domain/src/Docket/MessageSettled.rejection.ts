import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

/** A completed message cannot produce a second outcome.
 * @category rejections
 */
export class MessageSettled extends Domain.Rejection("MessageSettled", { messageId: S.NonEmptyString }) {}
