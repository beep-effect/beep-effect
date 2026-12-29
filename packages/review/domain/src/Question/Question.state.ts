import * as O from "effect/Option"
import * as S from "effect/Schema"

import { EpochMillis, RecordAnswer } from "@beep/review-contract"

/** Retain the answer as submitted and the host's original recording time.
 * @category state
 */
export const RecordedAnswer = S.Struct({
  answer: RecordAnswer,
  recordedAt: EpochMillis,
  revision: S.Int.check(S.isGreaterThan(0))
})

/** Keep the revision maximum separate from the answer selected for the digest.
 * @category state
 */
export const State = S.Struct({
  maximum: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  latest: S.OptionFromOptionalKey(RecordedAnswer)
})

/** Questions enter the digest before their first answer.
 * @category state
 */
export const initial = State.make({ maximum: 0, latest: O.none() })
