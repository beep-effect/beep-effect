/**
 * The day an instant belongs to at the practice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { LocalDate } from "@beep/schema/LocalDate";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";

/**
 * The calendar day an instant falls on in a time zone.
 *
 * **Details**
 *
 * It answers "which day is this, at the practice", so an instant late in the
 * evening is not dated to the next day because UTC has already rolled over.
 * The notice, the digest and the received date of a message all use it.
 *
 * **Example** (Read the practice day of an instant)
 *
 * ```ts
 * import { docketDayInZone } from "@beep/law-practice-use-cases/DailyNotice";
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option";
 *
 * const day = O.map(
 *   O.all({ instant: DateTime.make("2030-01-10T03:30:00Z"), zone: DateTime.zoneMakeNamed("America/Chicago") }),
 *   ({ instant, zone }) => docketDayInZone(instant, zone).toISOString()
 * );
 * console.log(day); // Some("2030-01-09")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const docketDayInZone: {
  (zone: DateTime.TimeZone): (instant: DateTime.DateTime) => LocalDate;
  (instant: DateTime.DateTime, zone: DateTime.TimeZone): LocalDate;
} = dual(2, (instant: DateTime.DateTime, zone: DateTime.TimeZone): LocalDate => {
  const parts = DateTime.toParts(DateTime.setZone(instant, zone));
  return LocalDate.make({ day: parts.day, month: parts.month, year: parts.year });
});
