import { $LawPracticeDomainId } from "@beep/identity/packages"
import { LocalDateFromString } from "@beep/schema/LocalDate"

const $I = $LawPracticeDomainId.create("values/CalendarDate/CalendarDate.model")

/**
 * **Details**
 *
 * Intake and Review exchange calendar days without a time or time zone.
 * LocalDate validates the month length on construction and decoding.
 * Keep the identifier used by existing docket and question records.
 *
 * **Example** (Decode a leap day)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { CalendarDate } from "@beep/shared-domain"
 *
 * const day = S.decodeUnknownSync(CalendarDate)("2028-02-29")
 * console.log(day.toISOString())
 * ```
 *
 * @category schemas
 */
export const CalendarDate = LocalDateFromString.pipe(
  $I.annoteSchema("CalendarDate", {
    description: "A day that exists in its month, encoded as an ISO date string (YYYY-MM-DD)."
  })
)

/** @category models */
export type CalendarDate = typeof CalendarDate.Type
