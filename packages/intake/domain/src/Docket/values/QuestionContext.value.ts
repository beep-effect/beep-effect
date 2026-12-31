import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { CalendarDate } from "@beep/shared-domain"
import { StoredMailboxIdentity } from "@beep/shared-domain/identity/StoredIdentity"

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

/**
 * Things the attorney should look at on a tentative entry.
 *
 * **Example** (Guard a flag)
 *
 * ```ts
 * import { DocketEntryFlag } from "@beep/intake-domain";
 *
 * console.log(DocketEntryFlag.is["dates-differ"]("dates-differ")); // true
 * ```
 *
 * @category values
 */
export const DocketEntryFlag = EntryFlag.annotate({
  description: "A reason the attorney should check a tentative entry.",
  ...StoredMailboxIdentity.DocketEntryFlag
})

/**
 * **Example** (Type a flag)
 *
 * ```ts
 * import type { DocketEntryFlag } from "@beep/intake-domain";
 *
 * const flag: DocketEntryFlag = "dates-differ";
 * console.log(flag); // "dates-differ"
 * ```
 *
 * @category values
 */
export type DocketEntryFlag = typeof DocketEntryFlag.Type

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
  receivedDate: S.OptionFromOptionalKey(CalendarDate),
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
