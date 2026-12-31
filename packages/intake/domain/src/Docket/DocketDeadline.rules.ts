/**
 * Docket deadline values and the pure date policy of the docket intake
 * overlay.
 *
 * **Details**
 *
 * Nothing here derives a response period from a rule table: a period is only
 * ever one that a source document states. Dates are nominal (no weekend,
 * holiday or closure roll), which is never later than the operative date.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { dual, pipe } from "effect/Function"
import * as O from "effect/Option"

import type { LocalDate } from "@beep/schema/LocalDate"
import { addDays, addMonths, diffInDays, isBefore, equals as isSameDate } from "@beep/schema/LocalDate"

import type { DocketDueDateCandidates } from "./values/DocketDueDate.value.ts"
import { DocketDueDate, DocketDueDateBasis } from "./values/DocketDueDate.value.ts"
import { DocketReminderLadder, DocketReminderRung } from "./values/DocketReminderLadder.value.ts"
import type { DocketResponsePeriod } from "./values/DocketResponsePeriod.value.ts"
import { DocketResponsePeriodUnit } from "./values/DocketResponsePeriod.value.ts"

/**
 * Nominal due date: the mail date plus the stated response period.
 *
 * **Details**
 *
 * Month arithmetic keeps the day of the month and clamps to the last day of a
 * shorter month (30 November plus three months is 28 or 29 February). The
 * result is not rolled past weekends, holidays or office closures.
 *
 * **Example** (Add a three-month period)
 *
 * ```ts
 * import { addDocketResponsePeriod, DocketResponsePeriod } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const due = addDocketResponsePeriod(
 *   LocalDate.make({ year: 2030, month: 11, day: 30 }),
 *   DocketResponsePeriod.make({ amount: 3, unit: "months" })
 * );
 * console.log(due.toISOString()); // "2031-02-28"
 * ```
 *
 * @category value-objects
 */
export const addDocketResponsePeriod: {
  (period: DocketResponsePeriod): (mailDate: LocalDate) => LocalDate
  (mailDate: LocalDate, period: DocketResponsePeriod): LocalDate
} = dual(2, (mailDate: LocalDate, period: DocketResponsePeriod): LocalDate =>
  DocketResponsePeriodUnit.is.months(period.unit)
    ? addMonths(mailDate, period.amount)
    : addDays(mailDate, period.amount)
)

/**
 * Whether the stated and the recomputed date both exist and differ.
 *
 * **Example** (Detect differing dates)
 *
 * ```ts
 * import { DocketDueDate, docketDatesDiffer } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 * import * as O from "effect/Option";
 *
 * const due = DocketDueDate.make({
 *   basis: "stated",
 *   computed: O.none(),
 *   date: LocalDate.make({ year: 2030, month: 4, day: 15 }),
 *   stated: LocalDate.makeOption({ year: 2030, month: 4, day: 15 })
 * });
 * console.log(docketDatesDiffer(due)); // false
 * ```
 *
 * @category value-objects
 */
export const docketDatesDiffer = (dueDate: DocketDueDate): boolean =>
  DocketDueDateBasis.is["earlier-of-differing"](dueDate.basis)

/**
 * Resolve the date a docket entry goes on from its two candidate dates.
 *
 * **Details**
 *
 * With no candidate there is no date: the result is `None`, and nothing is
 * guessed. When both exist and differ the earlier one wins and the basis
 * records the disagreement.
 *
 * **Example** (No candidates, no date)
 *
 * ```ts
 * import { DocketDueDateCandidates, resolveDocketDueDate } from "@beep/intake-domain";
 * import * as O from "effect/Option";
 *
 * console.log(O.isNone(resolveDocketDueDate(DocketDueDateCandidates.make({ computed: O.none(), stated: O.none() })))); // true
 * ```
 *
 * @category value-objects
 */
export const resolveDocketDueDate = (candidates: DocketDueDateCandidates): O.Option<DocketDueDate> => {
  const { computed, stated } = candidates

  return pipe(
    O.all({ computed, stated }),
    O.match({
      onNone: () =>
        pipe(
          stated,
          O.map((date) => DocketDueDate.make({ basis: "stated", computed, date, stated })),
          O.orElse(() => O.map(computed, (date) => DocketDueDate.make({ basis: "computed", computed, date, stated })))
        ),
      onSome: (both) =>
        O.some(
          isSameDate(both.stated, both.computed)
            ? DocketDueDate.make({ basis: "agreed", computed, date: both.stated, stated })
            : DocketDueDate.make({
                basis: "earlier-of-differing",
                computed,
                date: isBefore(both.stated, both.computed) ? both.stated : both.computed,
                stated
              })
        )
    })
  )
}

/**
 * Days before the due date at which a reminder event is placed.
 *
 * **Example** (Read the ladder offsets)
 *
 * ```ts
 * import { DOCKET_REMINDER_OFFSETS } from "@beep/intake-domain";
 *
 * console.log(DOCKET_REMINDER_OFFSETS); // [30, 14, 7, 1]
 * ```
 *
 * @category value-objects
 */
export const DOCKET_REMINDER_OFFSETS: A.NonEmptyReadonlyArray<number> = [30, 14, 7, 1]

/**
 * Build the reminder ladder for a due date as seen from `today`.
 *
 * **Details**
 *
 * A reminder is kept only when its day is strictly after `today`; a reminder
 * dated today or earlier would be noise, so it is dropped and the ladder is
 * marked truncated.
 *
 * **Example** (A full ladder)
 *
 * ```ts
 * import { docketReminderLadder } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const ladder = docketReminderLadder(
 *   LocalDate.make({ year: 2030, month: 4, day: 15 }),
 *   LocalDate.make({ year: 2030, month: 1, day: 2 })
 * );
 * console.log(ladder.rungs.map((rung) => rung.daysBefore)); // [30, 14, 7, 1]
 * ```
 *
 * @category value-objects
 */
export const docketReminderLadder: {
  (today: LocalDate): (dueDate: LocalDate) => DocketReminderLadder
  (dueDate: LocalDate, today: LocalDate): DocketReminderLadder
} = dual(2, (dueDate: LocalDate, today: LocalDate): DocketReminderLadder => {
  const daysUntilDue = diffInDays(dueDate, today)
  const rungs = pipe(
    DOCKET_REMINDER_OFFSETS,
    A.filter((daysBefore) => daysUntilDue > daysBefore),
    A.map((daysBefore) => DocketReminderRung.make({ date: addDays(dueDate, -daysBefore), daysBefore }))
  )

  return DocketReminderLadder.make({
    rungs,
    truncated: A.length(rungs) < A.length(DOCKET_REMINDER_OFFSETS)
  })
})
