import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"

/** A failed attempt stays eligible for another assessment. Only a provisional entry requests review.
 * @category state
 */
export const State = S.Struct({
  status: LiteralKit(["unseen", "retry", "entered", "not-docket", "review-requested"])
})

/** A message has no recorded attempt before its first assessment.
 * @category state
 */
export const initial = State.make({ status: "unseen" })
