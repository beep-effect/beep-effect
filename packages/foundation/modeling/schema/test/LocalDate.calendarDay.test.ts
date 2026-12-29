import { CalendarDay, calendarDayFromParts, calendarDayPattern } from "@beep/schema/LocalDate";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const isCalendarDay = S.is(CalendarDay);

const refusalMessage = <A>(decoded: Effect.Effect<A, S.SchemaError>): Effect.Effect<string> =>
  Effect.match(decoded, { onFailure: (error) => error.message, onSuccess: (value) => `decoded ${String(value)}` });

const isLeapYearModel = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const monthLengthsModel = (year: number): ReadonlyArray<number> => [
  31,
  isLeapYearModel(year) ? 29 : 28,
  31,
  30,
  31,
  30,
  31,
  31,
  30,
  31,
  30,
  31,
];

class WrittenParts extends S.Opaque<WrittenParts, { readonly brand: unique symbol }>()(
  S.Struct({
    year: S.Int.check(S.isBetween({ minimum: -3, maximum: 10_002 })),
    month: S.Int.check(S.isBetween({ minimum: -1, maximum: 14 })),
    day: S.Int.check(S.isBetween({ minimum: -1, maximum: 33 })),
  })
) {}

class LeapCandidates extends S.Opaque<LeapCandidates, { readonly brand: unique symbol }>()(
  S.Struct({
    century: S.Int.check(S.isBetween({ minimum: 1, maximum: 99 })),
    fourCenturies: S.Int.check(S.isBetween({ minimum: 1, maximum: 24 })),
    fourYears: S.Int.check(S.isBetween({ minimum: 1, maximum: 2499 })),
    smallYear: S.Int.check(S.isBetween({ minimum: 1, maximum: 120 })),
  })
) {}

const isOnTheCalendarModel = ({ year, month, day }: WrittenParts): boolean =>
  Num.between(year, { minimum: 1, maximum: 9999 }) &&
  O.exists(A.get(monthLengthsModel(year), month - 1), (length) => Num.between(day, { minimum: 1, maximum: length }));

const writtenModel = ({ year, month, day }: WrittenParts): string =>
  `${Str.padStart(4, "0")(String(year))}-${Str.padStart(2, "0")(String(month))}-${Str.padStart(2, "0")(String(day))}`;

const partsOf = (day: string): WrittenParts =>
  WrittenParts.make({
    year: Number.parseInt(Str.slice(0, 4)(day), 10),
    month: Number.parseInt(Str.slice(5, 7)(day), 10),
    day: Number.parseInt(Str.slice(8, 10)(day), 10),
  });

const agreesWithModel = (parts: WrittenParts): void => {
  const onTheCalendar = isOnTheCalendarModel(parts);
  expect(calendarDayFromParts(parts)).toEqual(onTheCalendar ? O.some(writtenModel(parts)) : O.none());
  expect(isCalendarDay(writtenModel(parts))).toBe(onTheCalendar);
};

describe("CalendarDay", () => {
  it("accepts real days from 0001-01-01 to 9999-12-31, leap days included", () => {
    for (const day of ["2024-02-29", "2000-02-29", "0400-02-29", "0004-02-29", "0001-01-01", "9999-12-31"]) {
      expect(isCalendarDay(day), day).toBe(true);
      expect(calendarDayPattern.test(day), day).toBe(true);
    }
  });

  it("refuses days the calendar lacks, year 0000, and parts written without padding", () => {
    for (const day of [
      "2023-02-29",
      "1900-02-29",
      "0100-02-29",
      "2024-02-30",
      "2024-04-31",
      "2024-13-01",
      "2024-00-10",
      "0000-01-01",
      "2024-2-3",
    ]) {
      expect(isCalendarDay(day), day).toBe(false);
      expect(calendarDayPattern.test(day), day).toBe(false);
    }
  });

  it.effect(
    "a refused day fails with the words a day on the calendar, written year-month-day",
    Effect.fnUntraced(function* (): Effect.fn.Return<void> {
      const message = yield* refusalMessage(S.decodeEffect(CalendarDay)("2024-02-30"));
      expect(message).toContain("a day on the calendar, written year-month-day");
    })
  );

  it("calendarDayFromParts pads small years and refuses fractional, negative and non-finite parts", () => {
    assertSome(calendarDayFromParts({ year: 4, month: 2, day: 29 }), "0004-02-29");
    assertSome(calendarDayFromParts({ year: 2024, month: 3, day: 4 }), "2024-03-04");
    for (const parts of [
      { year: 0, month: 1, day: 1 },
      { year: 10_000, month: 1, day: 1 },
      { year: 2024.5, month: 3, day: 4 },
      { year: 2024, month: 3.5, day: 4 },
      { year: 2024, month: 3, day: 1.5 },
      { year: -1, month: 3, day: 4 },
      { year: Number.POSITIVE_INFINITY, month: 3, day: 4 },
      { year: 2024, month: Number.NaN, day: 4 },
      { year: 2024, month: 3, day: Number.NEGATIVE_INFINITY },
      { year: 1e21, month: 3, day: 4 },
    ]) {
      assertNone(calendarDayFromParts(parts));
    }
  });

  it.prop(
    "calendarDayFromParts and the schema agree with a month-length model for drawn parts, days that do not exist included",
    [Arbitrary.schema(WrittenParts)],
    ([parts]) => agreesWithModel(parts),
    { arbitrary: fcRuns(2000) }
  );

  it.prop(
    "the 29th of February exists in every fourth year, in a century only when it divides by 400",
    [Arbitrary.schema(LeapCandidates)],
    ([drawn]) => {
      for (const year of [100 * drawn.century, 400 * drawn.fourCenturies, 4 * drawn.fourYears, drawn.smallYear]) {
        agreesWithModel(WrittenParts.make({ year, month: 2, day: 29 }));
      }
      expect(isCalendarDay(writtenModel(WrittenParts.make({ year: 100 * drawn.century, month: 2, day: 29 })))).toBe(
        drawn.century % 4 === 0
      );
      expect(
        isCalendarDay(writtenModel(WrittenParts.make({ year: 400 * drawn.fourCenturies, month: 2, day: 29 })))
      ).toBe(true);
    },
    { arbitrary: fcRuns(300) }
  );

  it.effect(
    "every value drawn from the schema's arbitrary, with no discard, is a real day the constructor writes back",
    Effect.fnUntraced(function* (): Effect.fn.Return<void, Arbitrary.SampleError> {
      const drawn = yield* Arbitrary.sampleEffect(Arbitrary.schema(CalendarDay), { count: 1000, maxDiscards: 0 });
      expect(drawn.length).toBe(1000);
      for (const day of drawn) {
        const parts = partsOf(day);
        expect(isOnTheCalendarModel(parts), day).toBe(true);
        assertSome(calendarDayFromParts(parts), day);
      }
    })
  );
});
