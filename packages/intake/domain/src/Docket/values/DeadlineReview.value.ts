import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"

import { QuestionContext } from "./QuestionContext.value.ts"

const Reason = LiteralKit([
  "no-usable-date",
  "due-date-past",
  "agents-disagree",
  "processing-failed",
  "flagged-low-confidence",
  "flagged-max-rounds",
  "deterministic-failure"
])
const Source = LiteralKit(["stated", "computed", "extractor", "reviewer", "tracked"])
const Candidate = S.Struct({ date: LocalDateFromString, source: Source })

/** Evidence and provisional calendar entry for a deadline that needs a decision.
 *
 * **Example** (Decode a missing date)
 *
 * ```ts
 * import { DeadlineReview } from "@beep/intake-domain"
 * import * as S from "effect/Schema"
 *
 * const review = S.decodeUnknownSync(DeadlineReview)({
 *   eventId: "entry-1", reason: "no-usable-date", candidateDates: []
 * })
 * ```
 *
 * @category values
 */
export const DeadlineReview = S.Struct({
  reason: Reason,
  context: S.OptionFromOptionalKey(QuestionContext),
  eventId: S.NonEmptyString,
  title: S.OptionFromOptionalKey(S.NonEmptyString),
  candidateDates: S.Array(Candidate)
})
