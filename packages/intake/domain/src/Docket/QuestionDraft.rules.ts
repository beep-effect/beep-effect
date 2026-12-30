import * as A from "effect/Array"
import * as O from "effect/Option"
import * as Order from "effect/Order"

import { Order as LocalDateOrder, equals } from "@beep/schema/LocalDate"

import type { DeadlineReview } from "./values/DeadlineReview.value.ts"

type Input = typeof DeadlineReview.Type
type Candidate = Input["candidateDates"][number]
const byDate = Order.mapInput(LocalDateOrder, ({ date }: Candidate) => date)
const sameDay = (left: Candidate, right: Candidate) => equals(left.date, right.date)
const alternatives = (reason: Input["reason"]): readonly ["handle-manually", "already-handled" | "not-a-deadline"] => [
  "handle-manually",
  reason === "due-date-past" ? "already-handled" : "not-a-deadline"
]

/** Keep all evidence and offer the earliest three distinct days alongside two choices that leave the calendar unchanged.
 *
 * **Gotchas**
 *
 * When sources agree on a date, the first source supplies the proposed change.
 *
 * **Example** (Offer manual handling for a missed date)
 *
 * ```ts
 * import { DeadlineReview, draftQuestion } from "@beep/intake-domain"
 * import * as S from "effect/Schema"
 *
 * const draft = draftQuestion(S.decodeUnknownSync(DeadlineReview)({
 *   eventId: "entry-1", reason: "due-date-past", candidateDates: []
 * }))
 * console.log(draft.alternatives)
 * ```
 *
 * @category rules
 */
export const draftQuestion = ({ candidateDates, eventId, title, reason, context }: Input) => {
  const evidence = A.sort(candidateDates, byDate)
  const days = A.take(A.dedupeAdjacentWith(evidence, sameDay), 3)
  return {
    reason,
    context,
    eventId,
    evidence,
    changes: A.map(days, ({ date, source }) => ({
      date,
      source,
      eventId,
      title: O.getOrElse(title, () => "Docket deadline")
    })),
    alternatives: alternatives(reason)
  }
}
