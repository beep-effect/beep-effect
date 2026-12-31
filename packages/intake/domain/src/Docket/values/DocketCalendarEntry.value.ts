import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"
import { StoredMailboxIdentity } from "@beep/shared-domain/identity/StoredIdentity"

import { DocketCategory } from "./DocketCategory.value.ts"

/**
 * **Example** (Guard an entry kind)
 *
 * ```ts
 * import { DocketEntryKind } from "@beep/intake-domain";
 *
 * console.log(DocketEntryKind.is.due("due")); // true
 * ```
 *
 * @category value-objects
 */
export const DocketEntryKind = LiteralKit(["due", "reminder", "needs-review", "digest"]).annotate({
  description: "Kind of calendar entry the docket intake pipeline writes.",
  ...StoredMailboxIdentity.DocketEntryKind
})

/**
 * **Example** (Type an entry kind)
 *
 * ```ts
 * import type { DocketEntryKind } from "@beep/intake-domain";
 *
 * const kind: DocketEntryKind = "due";
 * console.log(kind); // "due"
 * ```
 *
 * @category value-objects
 */
export type DocketEntryKind = typeof DocketEntryKind.Type

/**
 * **Example** (Make a calendar entry)
 *
 * ```ts
 * import { DocketCalendarEntry } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const entry = DocketCalendarEntry.make({
 *   bodyText: "Fixture body.",
 *   category: "Docket - unverified",
 *   date: LocalDate.make({ year: 2030, month: 4, day: 15 }),
 *   key: "docket:0123456789abcdef",
 *   kind: "due",
 *   subject: "[UNVERIFIED] Response due",
 *   tentative: true
 * });
 * console.log(entry.kind); // "due"
 * ```
 *
 * @category value-objects
 */
export class DocketCalendarEntry extends S.Opaque<DocketCalendarEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    bodyText: S.String.annotateKey({ description: "Plain-text body of the entry (never logged)." }),
    category: DocketCategory.annotateKey({ description: "The one docket category the entry carries." }),
    date: LocalDateFromString.annotateKey({ description: "The day the all-day entry falls on." }),
    key: S.NonEmptyString.annotateKey({ description: "Idempotency key stored on the entry." }),
    kind: DocketEntryKind.annotateKey({ description: "Kind of entry." }),
    subject: S.NonEmptyString.annotateKey({ description: "Subject of the entry (never logged)." }),
    tentative: S.Boolean.annotateKey({ description: "Shown as tentative when true, as free otherwise." })
  }).annotate({
    description: "One all-day calendar entry the pipeline wants to exist.",
    ...StoredMailboxIdentity.DocketCalendarEntry
  })
) {}

/**
 * **Example** (Make a written entry)
 *
 * ```ts
 * import { DocketWrittenEntry } from "@beep/intake-domain";
 *
 * console.log(DocketWrittenEntry.make({ eventId: "event-1" }).eventId); // "event-1"
 * ```
 *
 * @category value-objects
 */
export class DocketWrittenEntry extends S.Opaque<DocketWrittenEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: S.NonEmptyString.annotateKey({ description: "Provider id of the calendar event." }),
    webLink: S.String.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone),
      S.annotateKey({ description: "Link that opens the event in Outlook." })
    )
  }).annotate({
    description: "A calendar entry that exists in the mailbox.",
    ...StoredMailboxIdentity.DocketWrittenEntry
  })
) {}
