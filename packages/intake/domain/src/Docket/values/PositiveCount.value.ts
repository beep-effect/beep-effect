import * as S from "effect/Schema"

import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * Whole days or months allowed in a response period or reminder offset.
 *
 * **Example** (Reject a zero interval)
 *
 * ```ts
 * import { PositiveCount } from "@beep/intake-domain/Docket/values/PositiveCount.value"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PositiveCount)(0)) // false
 * ```
 *
 * @category validation
 */
export const PositiveCount = S.Int.check(S.isBetween({ maximum: 3660, minimum: 1 })).annotate({
  description: "A positive whole number of days or months, bounded to ten years of days.",
  ...StoredDeadlineIdentity.PositiveCount
})
