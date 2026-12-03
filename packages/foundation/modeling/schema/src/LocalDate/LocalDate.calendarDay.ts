/**
 * A day on the calendar, written year-month-day, as one pattern and as a plain
 * string schema drawn from it.
 *
 * **Details**
 *
 * The pattern encodes each month's real length and the Gregorian leap-year
 * rule, so `2024-02-30` and `2023-02-29` have the form of a date and are still
 * refused. Years run from `0001` to `9999`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import * as Str from "effect/String";
import { $SchemaId } from "../internal/SchemaId.ts";
import type * as O from "effect/Option";

const $I = $SchemaId.create("LocalDate");

const yearDigits = "(?:000[1-9]|00[1-9][0-9]|0[1-9][0-9]{2}|[1-9][0-9]{3})";
const leapYearOfNoCentury = "[0-9]{2}(?:0[48]|[2468][048]|[13579][26])";
const leapCenturyDividingByFourHundred = "(?:0[48]|[2468][048]|[13579][26])00";
const leapYearDigits = `(?:${leapYearOfNoCentury}|${leapCenturyDividingByFourHundred})`;
const thirtyOneDayMonthDay = "(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])";
const thirtyDayMonthDay = "(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)";
const februaryDayOfEveryYear = "02-(?:0[1-9]|1[0-9]|2[0-8])";
const monthDayOfEveryYear = `(?:${thirtyOneDayMonthDay}|${thirtyDayMonthDay}|${februaryDayOfEveryYear})`;

/**
 * The days on the calendar from `0001-01-01` to `9999-12-31`, written
 * year-month-day, as one regular expression.
 *
 * **Details**
 *
 * The 29th of February matches only in a leap year: a year that divides by 4,
 * a century only when it divides by 400 (`0400`, `2000` match; `0100`, `1900`
 * do not). Year `0000` is refused. The pattern uses no lookaround, so Effect's
 * `Arbitrary` draws values straight from it.
 *
 * **Example** (Test a written day against the pattern)
 *
 * ```ts import.meta.vitest name="Test a written day against the pattern"
 * import { calendarDayPattern } from "@beep/schema/LocalDate"
 *
 * calendarDayPattern.test("2024-02-29") // => true
 * calendarDayPattern.test("2023-02-29") // => false
 * calendarDayPattern.test("2024-04-31") // => false
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const calendarDayPattern = new RegExp(`^(?:${yearDigits}-${monthDayOfEveryYear}|${leapYearDigits}-02-29)$`);

/**
 * **Details**
 *
 * The value stays a plain string, the form a database column or a wire
 * payload holds. Its arbitrary is drawn from {@link calendarDayPattern}, so
 * every drawn value is a real day.
 *
 * **Example** (Check written days)
 *
 * ```ts import.meta.vitest name="Check written days"
 * import * as S from "effect/Schema"
 * import { CalendarDay } from "@beep/schema/LocalDate"
 *
 * const isCalendarDay = S.is(CalendarDay)
 *
 * isCalendarDay("2000-02-29") // => true
 * isCalendarDay("1900-02-29") // => false
 * isCalendarDay("2024-2-3") // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const CalendarDay = S.String.check(
  S.isPattern(
    calendarDayPattern,
    $I.annote("CalendarDayCheck", {
      title: "Calendar Day",
      description: "A year-month-day string naming a day the Gregorian calendar has, from year 0001 to 9999.",
      expected: "a day on the calendar, written year-month-day",
    })
  )
).pipe(
  $I.annoteSchema("CalendarDay", {
    description: "A day on the calendar, written year-month-day (YYYY-MM-DD), from 0001-01-01 to 9999-12-31.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CalendarDay = typeof CalendarDay.Type;

/**
 * @category models
 * @since 0.0.0
 */
export declare namespace CalendarDay {
  /**
   * @category models
   * @since 0.0.0
   */
  export type Encoded = string;
}

const padYear = Str.padStart(4, "0");
const padMonthOrDay = Str.padStart(2, "0");
const decodeCalendarDayOption = S.decodeOption(CalendarDay);

/**
 * Write a year, a month and a day as a {@link CalendarDay}, or none when the
 * calendar has no such day.
 *
 * **Details**
 *
 * The parts are zero-padded and the candidate decoded through
 * {@link CalendarDay}, so this accepts exactly what the schema accepts. A
 * fractional, negative or non-finite part, or a year outside `1..9999`, gives
 * none. No JavaScript `Date` is built: `Date` rolls February 30 over into
 * March.
 *
 * **Example** (Write days from their parts)
 *
 * ```ts import.meta.vitest name="Write days from their parts"
 * import * as O from "effect/Option"
 * import { calendarDayFromParts } from "@beep/schema/LocalDate"
 *
 * calendarDayFromParts({ year: 400, month: 2, day: 29 }) // => O.some("0400-02-29")
 * O.isNone(calendarDayFromParts({ year: 2026, month: 2, day: 30 })) // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const calendarDayFromParts = (parts: {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}): O.Option<CalendarDay> =>
  decodeCalendarDayOption(
    `${padYear(String(parts.year))}-${padMonthOrDay(String(parts.month))}-${padMonthOrDay(String(parts.day))}`
  );
