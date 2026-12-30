import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"

/** Reasons to check the entry, in the order recorded by Intake.
 * @category values
 */
export const EntryFlag = LiteralKit([
  "dates-differ",
  "matter-ambiguous",
  "matter-suggested",
  "matter-not-found",
  "matter-unverified",
  "matter-lookup-failed",
  "ladder-truncated",
  "source-document-missing",
  "due-date-past",
  "junk-folder",
  "deleted-folder",
  "tracked-date-differs",
  "tracked-dates-unavailable"
])

const text = S.OptionFromOptionalKey(S.NonEmptyString)

/** Context available to the local publisher. Older records can omit every detail.
 *
 * **Gotchas**
 *
 * Mail and matter fields may contain private information. Keep them out of diagnostics.
 *
 * @category values
 */
export const QuestionContext = S.Struct({
  subject: text,
  sender: text,
  receivedDate: S.OptionFromOptionalKey(LocalDateFromString),
  messageLink: text,
  entryLink: text,
  matter: text,
  docket: text,
  conversationId: text,
  flags: S.Array(EntryFlag),
  review: S.OptionFromOptionalKey(
    S.Struct({
      rounds: S.Natural,
      maxRounds: S.Int.check(S.isBetween({ minimum: 1, maximum: 10 }))
    })
  )
})
