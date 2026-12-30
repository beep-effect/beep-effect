import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"

import { DeadlineReview } from "./DeadlineReview.value.ts"

const Stage = LiteralKit(["mailbox", "enter", "review", "lookup", "tracked-dates", "calendar", "store"])

/** The attempt completed without a provisional calendar entry.
 * @category values
 */
export const Attempt = S.Union([
  S.TaggedStruct("IntakeFailed", { stage: Stage }),
  S.TaggedStruct("NotDocketItem", {}),
  S.TaggedStruct("DocketEntered", { eventId: S.NonEmptyString })
])

/** A provisional entry carries the evidence required to draft its question.
 * @category values
 */
export const Assessment = S.Union([...Attempt.members, S.TaggedStruct("DocketNeedsReview", { review: DeadlineReview })])
