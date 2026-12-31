import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"
import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * **Details**
 *
 * The sheet's `Date Type` column says `Due Date` (sometimes `Due`),
 * `Final Date` or `Reminder`; anything else is `other`. Only `due-date` and
 * `final-date` rows are deadlines the cross-check compares.
 *
 * **Example** (Guard a tracked date type)
 *
 * ```ts
 * import { TrackedDateType } from "@beep/intake-domain";
 *
 * console.log(TrackedDateType.is["final-date"]("final-date")); // true
 * ```
 *
 * @category value-objects
 */
export const TrackedDateType = LiteralKit(["due-date", "reminder", "final-date", "other"]).annotate({
  description: "Kind of a tracked date on the attorney's docket sheet.",
  ...StoredDeadlineIdentity.TrackedDateType
})

/**
 * **Example** (Type a tracked date type)
 *
 * ```ts
 * import type { TrackedDateType } from "@beep/intake-domain";
 *
 * const type: TrackedDateType = "due-date";
 * console.log(type); // "due-date"
 * ```
 *
 * @category value-objects
 */
export type TrackedDateType = typeof TrackedDateType.Type

/**
 * **Example** (Make a tracked date)
 *
 * ```ts
 * import { TrackedDate } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const tracked = TrackedDate.make({
 *   date: LocalDate.make({ year: 2030, month: 4, day: 8 }),
 *   dateType: "due-date",
 *   docket: "0000.00001US01",
 *   name: "Response"
 * });
 * console.log(tracked.dateType); // "due-date"
 * ```
 *
 * @category value-objects
 */
export class TrackedDate extends S.Opaque<TrackedDate, { readonly brand: unique symbol }>()(
  S.Struct({
    date: LocalDateFromString.annotateKey({ description: "The tracked date." }),
    dateType: TrackedDateType.annotateKey({ description: "Kind of tracked date." }),
    docket: S.NonEmptyString.annotateKey({ description: "The docket the row belongs to, as asked for." }),
    name: S.String.annotateKey({ description: "What the date is for, as the sheet names it." })
  }).annotate({
    description: "One tracked date of one docket on the attorney's docket sheet.",
    ...StoredDeadlineIdentity.TrackedDate
  })
) {}

/**
 * **Details**
 *
 * - `stated`: the message states the date outright;
 * - `computed`: computed from the mailing date and the response period;
 * - `extractor`: the first reader's date in an agent review;
 * - `reviewer`: the second reader's date in an agent review;
 * - `tracked`: the date the attorney's docket sheet already tracks.
 *
 * **Example** (Guard a candidate source)
 *
 * ```ts
 * import { DocketCandidateDateSource } from "@beep/intake-domain"
 *
 * console.log(DocketCandidateDateSource.is.stated("stated")) // true
 * ```
 *
 * @category value-objects
 */
export const DocketCandidateDateSource = LiteralKit([
  "stated",
  "computed",
  "extractor",
  "reviewer",
  "tracked"
]).annotate({
  description: "Where a candidate due date came from: stated, computed, either agent reader, or the docket sheet.",
  ...StoredDeadlineIdentity.DocketCandidateDateSource
})

/**
 * @see {@link DocketCandidateDateSource} for the sources.
 * @category value-objects
 */
export type DocketCandidateDateSource = typeof DocketCandidateDateSource.Type

/**
 * **Example** (Decode a stated date)
 *
 * ```ts
 * import { DocketCandidateDate } from "@beep/intake-domain"
 * import * as S from "effect/Schema"
 *
 * const candidate = S.decodeUnknownOption(DocketCandidateDate)({ date: "2026-11-02", source: "stated" })
 * console.log(candidate._tag) // "Some"
 * ```
 *
 * @category value-objects
 */
export class DocketCandidateDate extends S.Opaque<DocketCandidateDate, { readonly brand: unique symbol }>()(
  S.Struct({
    date: LocalDateFromString.annotateKey({ description: "The candidate due date." }),
    source: DocketCandidateDateSource.annotateKey({ description: "Where the date came from." })
  }).annotate({
    description: "One date a docket item's deadline could be, with where it came from.",
    ...StoredDeadlineIdentity.DocketCandidateDate
  })
) {}
