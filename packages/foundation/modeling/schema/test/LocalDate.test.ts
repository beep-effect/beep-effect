import { fcRuns } from "@beep/fc-runs";
import {
  addDays,
  addMonths,
  addYears,
  calendarDayFromParts,
  daysInMonth,
  diffInDays,
  endOfMonth,
  endOfYear,
  equals,
  fromDate,
  fromDateTime,
  fromString,
  isAfter,
  isBefore,
  isLeapYear,
  isLocalDate,
  LocalDate,
  LocalDateFromString,
  Order,
  startOfMonth,
  startOfYear,
  today,
  todayEffect,
} from "@beep/schema/LocalDate";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as S from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

const decodeLocalDate = S.decodeEffect(LocalDate);
const decodeLocalDateFromString = S.decodeEffect(LocalDateFromString);
const decodeLocalDateEffect = S.decodeEffect(LocalDate);
const decodeUnknownLocalDate = S.decodeUnknownEffect(LocalDate);
const encodeLocalDate = S.encodeEffect(LocalDate);
const encodeLocalDateFromString = S.encodeEffect(LocalDateFromString);
const encodeLocalDateEffect = S.encodeEffect(LocalDate);

const LocalDateArbitrary = Arbitrary.schema(LocalDate);
const refusalMessage = <A>(decoded: Effect.Effect<A, S.SchemaError>): Effect.Effect<string> =>
  Effect.match(decoded, { onFailure: (error) => error.message, onSuccess: (value) => `decoded ${String(value)}` });
const TestParams = S.Struct({
  startDate: LocalDateFromString,
  endDate: LocalDateFromString,
});
const decodeTestParams = S.decodeEffect(TestParams);
const encodeTestParams = S.encodeEffect(TestParams);
const OptionalDateParams = S.Struct({
  requiredDate: LocalDateFromString,
  optionalDate: S.optionalKey(LocalDateFromString),
});
const decodeOptionalDateParams = S.decodeEffect(OptionalDateParams);

describe("LocalDate", () => {
  describe("validation", () => {
    it.effect(
      "accepts valid dates",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const date = yield* decode({ year: 2024, month: 6, day: 15 });
        expect(date.year).toBe(2024);
        expect(date.month).toBe(6);
        expect(date.day).toBe(15);
      })
    );

    it.effect(
      "accepts edge case dates",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const jan1 = yield* decode({ year: 2024, month: 1, day: 1 });
        expect(jan1.month).toBe(1);
        expect(jan1.day).toBe(1);

        const dec31 = yield* decode({ year: 2024, month: 12, day: 31 });
        expect(dec31.month).toBe(12);
        expect(dec31.day).toBe(31);
      })
    );

    it.effect(
      "accepts dates from previous years (historical data entry)",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const pastDate2024 = yield* decode({ year: 2024, month: 1, day: 15 });
        expect(pastDate2024.year).toBe(2024);
        expect(pastDate2024.month).toBe(1);
        expect(pastDate2024.day).toBe(15);

        const pastDate2020 = yield* decode({ year: 2020, month: 6, day: 30 });
        expect(pastDate2020.year).toBe(2020);
        expect(pastDate2020.month).toBe(6);
        expect(pastDate2020.day).toBe(30);
      })
    );

    it.effect(
      "accepts dates far in the past (year 2000, 1900)",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const y2k = yield* decode({ year: 2000, month: 1, day: 1 });
        expect(y2k.year).toBe(2000);
        expect(y2k.month).toBe(1);
        expect(y2k.day).toBe(1);

        const old1900 = yield* decode({ year: 1900, month: 12, day: 31 });
        expect(old1900.year).toBe(1900);
        expect(old1900.month).toBe(12);
        expect(old1900.day).toBe(31);

        const minYear = yield* decode({ year: 1, month: 1, day: 1 });
        expect(minYear.year).toBe(1);
      })
    );

    it.effect(
      "rejects invalid month",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const result0 = yield* Effect.exit(decode({ year: 2024, month: 0, day: 15 }));
        pipe(result0, Exit.isFailure, assertTrue);

        const result13 = yield* Effect.exit(decode({ year: 2024, month: 13, day: 15 }));
        pipe(result13, Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects invalid day",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const result0 = yield* Effect.exit(decode({ year: 2024, month: 6, day: 0 }));
        pipe(result0, Exit.isFailure, assertTrue);

        const result32 = yield* Effect.exit(decode({ year: 2024, month: 6, day: 32 }));
        pipe(result32, Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects invalid year",
      Effect.fnUntraced(function* () {
        const decode = decodeUnknownLocalDate;

        const result0 = yield* Effect.exit(decode({ year: 0, month: 6, day: 15 }));
        pipe(result0, Exit.isFailure, assertTrue);

        const result10000 = yield* Effect.exit(decode({ year: 10000, month: 6, day: 15 }));
        pipe(result10000, Exit.isFailure, assertTrue);
      })
    );

    it("make refuses a day its month does not have, and makeOption gives none", () => {
      for (const parts of [
        { year: 2024, month: 2, day: 31 },
        { year: 2024, month: 2, day: 30 },
        { year: 2023, month: 2, day: 29 },
        { year: 1900, month: 2, day: 29 },
        { year: 2024, month: 4, day: 31 },
      ]) {
        expect(() => LocalDate.make(parts)).toThrow();
        assertNone(LocalDate.makeOption(parts));
      }
      expect(LocalDate.make({ year: 2024, month: 2, day: 29 }).toISOString()).toBe("2024-02-29");
      expect(LocalDate.make({ year: 400, month: 2, day: 29 }).toISOString()).toBe("0400-02-29");
    });

    it.effect(
      "LocalDate.decodeEffect decodes data-first and data-last, and refuses a day its month does not have",
      Effect.fnUntraced(function* (): Effect.fn.Return<void, S.SchemaError> {
        const dataFirst = yield* LocalDate.decodeEffect({ year: 2024, month: 2, day: 29 });
        const dataLast = yield* LocalDate.decodeEffect()({ year: 2024, month: 2, day: 29 });
        expect(equals(dataFirst, dataLast)).toBe(true);
        const message = yield* refusalMessage(LocalDate.decodeEffect({ year: 2024, month: 2, day: 30 }));
        expect(message).toContain("a day on the calendar");
      })
    );

    it.effect(
      "decoding refuses a day its month does not have",
      Effect.fnUntraced(function* (): Effect.fn.Return<void> {
        const message = yield* refusalMessage(decodeUnknownLocalDate({ year: 2024, month: 2, day: 31 }));
        expect(message).toContain("a day on the calendar");
      })
    );

    it.effect(
      "the class arbitrary draws only days their month has",
      Effect.fnUntraced(function* (): Effect.fn.Return<void, Arbitrary.SampleError> {
        const drawn = yield* Arbitrary.sampleEffect(LocalDateArbitrary, { count: 1000 });
        expect(drawn.length).toBe(1000);
        for (const date of drawn) {
          expect(date.day, date.toISOString()).toBeLessThanOrEqual(daysInMonth(date.year, date.month));
          assertSome(calendarDayFromParts(date), date.toISOString());
        }
      })
    );
  });

  describe("type guard", () => {
    it("isLocalDate returns true for LocalDate instances", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      expect(isLocalDate(date)).toBe(true);
    });

    it("isLocalDate returns false for non-LocalDate values", () => {
      expect(isLocalDate({ year: 2024, month: 6, day: 15 })).toBe(false);
      expect(isLocalDate("2024-06-15")).toBe(false);
      expect(isLocalDate(null)).toBe(false);
      expect(isLocalDate(undefined)).toBe(false);
    });
  });

  describe("S.make() constructor", () => {
    it("creates LocalDate using Schema's .make()", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      expect(date.year).toBe(2024);
      expect(date.month).toBe(6);
      expect(date.day).toBe(15);
    });
  });

  describe("toISOString", () => {
    it("formats date as ISO string", () => {
      expect(LocalDate.make({ year: 2024, month: 6, day: 15 }).toISOString()).toBe("2024-06-15");
      expect(LocalDate.make({ year: 2024, month: 1, day: 1 }).toISOString()).toBe("2024-01-01");
      expect(LocalDate.make({ year: 2024, month: 12, day: 31 }).toISOString()).toBe("2024-12-31");
    });

    it("pads year, month, and day correctly", () => {
      expect(LocalDate.make({ year: 999, month: 1, day: 1 }).toISOString()).toBe("0999-01-01");
      expect(LocalDate.make({ year: 99, month: 1, day: 1 }).toISOString()).toBe("0099-01-01");
    });
  });

  describe("toString", () => {
    it("returns ISO string", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      expect(date.toString()).toBe("2024-06-15");
    });
  });

  describe("fromString", () => {
    it.effect(
      "parses valid ISO date strings",
      Effect.fnUntraced(function* () {
        const date = yield* fromString("2024-06-15");
        expect(date.year).toBe(2024);
        expect(date.month).toBe(6);
        expect(date.day).toBe(15);
      })
    );

    it.effect(
      "rejects invalid date strings",
      Effect.fnUntraced(function* () {
        const result = yield* Effect.exit(fromString("invalid"));
        pipe(result, Exit.isFailure, assertTrue);
      })
    );

    it.effect(
      "rejects dates with invalid format",
      Effect.fnUntraced(function* () {
        const result1 = yield* Effect.exit(fromString("2024/06/15"));
        pipe(result1, Exit.isFailure, assertTrue);

        const result2 = yield* Effect.exit(fromString("06-15-2024"));
        pipe(result2, Exit.isFailure, assertTrue);
      })
    );
  });

  describe("fromDate", () => {
    it("creates LocalDate from JavaScript Date", () => {
      const jsDate = DateTime.toDateUtc(DateTime.makeUnsafe("2024-06-15T00:00:00.000Z"));
      const date = fromDate(jsDate);
      expect(date.year).toBe(2024);
      expect(date.month).toBe(6);
      expect(date.day).toBe(15);
    });
  });

  describe("fromDateTime", () => {
    it("creates LocalDate from DateTime", () => {
      const dt = DateTime.makeUnsafe({ year: 2024, month: 6, day: 15 });
      const date = fromDateTime(dt);
      expect(date.year).toBe(2024);
      expect(date.month).toBe(6);
      expect(date.day).toBe(15);
    });
  });

  describe("toDateTime", () => {
    it("converts LocalDate to DateTime at midnight UTC", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const dt = date.toDateTime();
      const parts = DateTime.toPartsUtc(dt);
      expect(parts.year).toBe(2024);
      expect(parts.month).toBe(6);
      expect(parts.day).toBe(15);
      expect(parts.hour).toBe(0);
      expect(parts.minute).toBe(0);
      expect(parts.second).toBe(0);
    });
  });

  describe("toDate", () => {
    it("converts LocalDate to JavaScript Date at midnight UTC", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const jsDate = date.toDate();
      expect(jsDate.getUTCFullYear()).toBe(2024);
      expect(jsDate.getUTCMonth(), "JS Date months are zero-based, so June is 5").toBe(5);
      expect(jsDate.getUTCDate()).toBe(15);
      expect(jsDate.getUTCHours()).toBe(0);
    });
  });

  describe("today", () => {
    it("returns current date", () => {
      const before = DateTime.toDateUtc(DateTime.nowUnsafe());
      const t = today();
      const after = DateTime.toDateUtc(DateTime.nowUnsafe());
      expect(
        [
          [before.getUTCFullYear(), before.getUTCMonth() + 1, before.getUTCDate()],
          [after.getUTCFullYear(), after.getUTCMonth() + 1, after.getUTCDate()],
        ],
        "UTC midnight may fall between the operation and either observation"
      ).toContainEqual([t.year, t.month, t.day]);
    });
  });

  describe("todayEffect", () => {
    it.effect(
      "returns the date from TestClock (starts at epoch)",
      Effect.fnUntraced(function* () {
        const date = yield* todayEffect;
        expect(date.year).toBe(1970);
        expect(date.month).toBe(1);
        expect(date.day).toBe(1);
      })
    );

    it.effect(
      "advances with TestClock.adjust",
      Effect.fnUntraced(function* () {
        const initial = yield* todayEffect;
        expect(initial.toISOString()).toBe("1970-01-01");

        yield* TestClock.adjust(Duration.days(365));

        const afterYear = yield* todayEffect;
        expect(afterYear.year).toBe(1971);
        expect(afterYear.month).toBe(1);
        expect(afterYear.day).toBe(1);
      })
    );

    it.effect(
      "handles specific date via TestClock.setTime",
      Effect.fnUntraced(function* () {
        const targetDate = DateTime.toDateUtc(DateTime.makeUnsafe("2024-06-15T00:00:00.000Z"));
        yield* TestClock.setTime(targetDate.getTime());

        const date = yield* todayEffect;
        expect(date.year).toBe(2024);
        expect(date.month).toBe(6);
        expect(date.day).toBe(15);
      })
    );

    it.live("returns real current date with live effect", () =>
      Effect.gen(function* () {
        const now1 = yield* DateTime.now;
        const before = DateTime.toDateUtc(now1);
        const date = yield* todayEffect;
        const now2 = yield* DateTime.now;
        const after = DateTime.toDateUtc(now2);
        expect(
          [
            [before.getUTCFullYear(), before.getUTCMonth() + 1, before.getUTCDate()],
            [after.getUTCFullYear(), after.getUTCMonth() + 1, after.getUTCDate()],
          ],
          "the live clock holds even when UTC midnight falls between the observations"
        ).toContainEqual([date.year, date.month, date.day]);
      })
    );
  });

  describe("Order", () => {
    it("compares dates correctly", () => {
      const date1 = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const date2 = LocalDate.make({ year: 2024, month: 6, day: 16 });
      const date3 = LocalDate.make({ year: 2024, month: 7, day: 1 });
      const date4 = LocalDate.make({ year: 2025, month: 1, day: 1 });

      expect(Order(date1, date2)).toBe(-1);
      expect(Order(date2, date1)).toBe(1);
      expect(Order(date1, date1)).toBe(0);
      expect(Order(date1, date3)).toBe(-1);
      expect(Order(date1, date4)).toBe(-1);
    });
  });

  describe("isBefore", () => {
    it("returns true when first date is before second", () => {
      expect(
        isBefore(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 16 }))
      ).toBe(true);
      expect(
        isBefore(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 7, day: 1 }))
      ).toBe(true);
      expect(
        isBefore(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2025, month: 1, day: 1 }))
      ).toBe(true);
    });

    it("returns false when first date is not before second", () => {
      expect(
        isBefore(LocalDate.make({ year: 2024, month: 6, day: 16 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(false);
      expect(
        isBefore(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(false);
    });
  });

  describe("isAfter", () => {
    it("returns true when first date is after second", () => {
      expect(
        isAfter(LocalDate.make({ year: 2024, month: 6, day: 16 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(true);
      expect(
        isAfter(LocalDate.make({ year: 2024, month: 7, day: 1 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(true);
      expect(
        isAfter(LocalDate.make({ year: 2025, month: 1, day: 1 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(true);
    });

    it("returns false when first date is not after second", () => {
      expect(
        isAfter(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 16 }))
      ).toBe(false);
      expect(
        isAfter(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(false);
    });
  });

  describe("equals", () => {
    it("returns true for equal dates", () => {
      expect(
        equals(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 15 }))
      ).toBe(true);
    });

    it("returns false for different dates", () => {
      expect(
        equals(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 6, day: 16 }))
      ).toBe(false);
      expect(
        equals(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2024, month: 7, day: 15 }))
      ).toBe(false);
      expect(
        equals(LocalDate.make({ year: 2024, month: 6, day: 15 }), LocalDate.make({ year: 2025, month: 6, day: 15 }))
      ).toBe(false);
    });
  });

  describe("addDays", () => {
    it("adds days correctly", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = addDays(date, 5);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(6);
      expect(result.day).toBe(20);
    });

    it("handles month overflow", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 30 });
      const result = addDays(date, 5);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(7);
      expect(result.day).toBe(5);
    });

    it("handles negative days", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = addDays(date, -5);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(6);
      expect(result.day).toBe(10);
    });
  });

  describe("addMonths", () => {
    it("adds months correctly", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = addMonths(date, 3);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(9);
      expect(result.day).toBe(15);
    });

    it("handles year overflow", () => {
      const date = LocalDate.make({ year: 2024, month: 11, day: 15 });
      const result = addMonths(date, 3);
      expect(result.year).toBe(2025);
      expect(result.month).toBe(2);
      expect(result.day).toBe(15);
    });
  });

  describe("addYears", () => {
    it("adds years correctly", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = addYears(date, 2);
      expect(result.year).toBe(2026);
      expect(result.month).toBe(6);
      expect(result.day).toBe(15);
    });
  });

  describe("diffInDays", () => {
    it("calculates difference in days", () => {
      const date1 = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const date2 = LocalDate.make({ year: 2024, month: 6, day: 20 });
      expect(diffInDays(date2, date1)).toBe(5);
      expect(diffInDays(date1, date2)).toBe(-5);
    });
  });

  describe("startOfMonth", () => {
    it("returns first day of month", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = startOfMonth(date);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(6);
      expect(result.day).toBe(1);
    });
  });

  describe("endOfMonth", () => {
    it("returns last day of month", () => {
      const june = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const juneEnd = endOfMonth(june);
      expect(juneEnd.day).toBe(30);

      const july = LocalDate.make({ year: 2024, month: 7, day: 15 });
      const julyEnd = endOfMonth(july);
      expect(julyEnd.day).toBe(31);

      const feb = LocalDate.make({ year: 2024, month: 2, day: 15 });
      const febEnd = endOfMonth(feb);
      expect(febEnd.day, "2024 is a leap year").toBe(29);
    });
  });

  describe("startOfYear", () => {
    it("returns January 1st", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = startOfYear(date);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(1);
      expect(result.day).toBe(1);
    });
  });

  describe("endOfYear", () => {
    it("returns December 31st", () => {
      const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const result = endOfYear(date);
      expect(result.year).toBe(2024);
      expect(result.month).toBe(12);
      expect(result.day).toBe(31);
    });
  });

  describe("isLeapYear", () => {
    it("correctly identifies leap years", () => {
      expect(isLeapYear(2024)).toBe(true);
      expect(isLeapYear(2000)).toBe(true);
      expect(isLeapYear(2023)).toBe(false);
      expect(isLeapYear(1900), "1900 is divisible by 100 but not 400").toBe(false);
    });
  });

  describe("daysInMonth", () => {
    it("returns correct days for each month", () => {
      expect(daysInMonth(2024, 1)).toBe(31);
      expect(daysInMonth(2024, 2)).toBe(29);
      expect(daysInMonth(2023, 2)).toBe(28);
      expect(daysInMonth(2024, 4)).toBe(30);
      expect(daysInMonth(2024, 6)).toBe(30);
      expect(daysInMonth(2024, 7)).toBe(31);
    });
  });

  describe("equality", () => {
    it("Equal.equals works for LocalDate", () => {
      const date1 = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const date2 = LocalDate.make({ year: 2024, month: 6, day: 15 });
      const date3 = LocalDate.make({ year: 2024, month: 6, day: 16 });

      expect(Equal.equals(date1, date2)).toBe(true);
      expect(Equal.equals(date1, date3)).toBe(false);
    });
  });

  describe("encoding", () => {
    it.effect.prop(
      "round-trips schema-derived LocalDate values through the schema codec",
      [LocalDateArbitrary],
      Effect.fnUntraced(function* ([date]) {
        const encoded = yield* encodeLocalDateEffect(date);
        const decoded = yield* decodeLocalDateEffect(encoded);

        expect(decoded).toBeInstanceOf(LocalDate);
        expect(equals(decoded, date)).toBe(true);

        return true;
      }),
      { arbitrary: fcRuns(50) }
    );

    it.effect(
      "encodes and decodes LocalDate",
      Effect.fnUntraced(function* () {
        const original = LocalDate.make({ year: 2024, month: 6, day: 15 });
        const encoded = yield* encodeLocalDate(original);
        const decoded = yield* decodeLocalDate(encoded);

        expect(decoded.year).toBe(original.year);
        expect(decoded.month).toBe(original.month);
        expect(decoded.day).toBe(original.day);
      })
    );
  });

  describe("LocalDateFromString", () => {
    describe("decoding", () => {
      it.effect(
        "parses valid ISO date strings",
        Effect.fnUntraced(function* () {
          const date = yield* decodeLocalDateFromString("2024-06-15");
          expect(date.year).toBe(2024);
          expect(date.month).toBe(6);
          expect(date.day).toBe(15);
        })
      );

      it.effect(
        "parses edge case dates",
        Effect.fnUntraced(function* () {
          const jan1 = yield* decodeLocalDateFromString("2024-01-01");
          expect(jan1.year).toBe(2024);
          expect(jan1.month).toBe(1);
          expect(jan1.day).toBe(1);

          const dec31 = yield* decodeLocalDateFromString("2024-12-31");
          expect(dec31.year).toBe(2024);
          expect(dec31.month).toBe(12);
          expect(dec31.day).toBe(31);
        })
      );

      it.effect(
        "parses past dates from previous years (historical data entry)",
        Effect.fnUntraced(function* () {
          const date2024 = yield* decodeLocalDateFromString("2024-01-15");
          expect(date2024.year).toBe(2024);
          expect(date2024.month).toBe(1);
          expect(date2024.day).toBe(15);

          const date2020 = yield* decodeLocalDateFromString("2020-06-30");
          expect(date2020.year).toBe(2020);
          expect(date2020.month).toBe(6);
          expect(date2020.day).toBe(30);

          const y2k = yield* decodeLocalDateFromString("2000-01-01");
          expect(y2k.year).toBe(2000);
          expect(y2k.month).toBe(1);
          expect(y2k.day).toBe(1);

          const date1900 = yield* decodeLocalDateFromString("1900-12-31");
          expect(date1900.year).toBe(1900);
          expect(date1900.month).toBe(12);
          expect(date1900.day).toBe(31);
        })
      );

      it.effect(
        "parses leap year February 29",
        Effect.fnUntraced(function* () {
          const feb29 = yield* decodeLocalDateFromString("2024-02-29");
          expect(feb29.year).toBe(2024);
          expect(feb29.month).toBe(2);
          expect(feb29.day).toBe(29);
        })
      );

      it.effect(
        "rejects invalid format - wrong separator",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024/06/15"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid format - US format",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("06-15-2024"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid format - no separators",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("20240615"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid format - random string",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("invalid"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid format - empty string",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString(""));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid month - 0",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-00-15"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects year 0000",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("0000-01-15"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid month - 13",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-13-15"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid day - 0",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-06-00"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid day - 32 for month with 31 days",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-07-32"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects invalid day - 31 for month with 30 days",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-06-31"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects February 29 in non-leap year",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2023-02-29"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "rejects February 30",
        Effect.fnUntraced(function* () {
          const result = yield* Effect.exit(decodeLocalDateFromString("2024-02-30"));
          pipe(result, Exit.isFailure, assertTrue);
        })
      );

      it.effect(
        "a refused string fails with the words a day on the calendar, written year-month-day",
        Effect.fnUntraced(function* (): Effect.fn.Return<void> {
          for (const written of ["2024-02-30", "2023-02-29", "2024-2-3", "0000-01-01"]) {
            const message = yield* refusalMessage(decodeLocalDateFromString(written));
            expect(message, written).toContain("a day on the calendar, written year-month-day");
          }
          const fromStringMessage = yield* refusalMessage(fromString("2024-04-31"));
          expect(fromStringMessage).toContain("a day on the calendar, written year-month-day");
        })
      );

      it.effect(
        "reads the leap days of small years and of centuries that divide by 400",
        Effect.fnUntraced(function* (): Effect.fn.Return<void, S.SchemaError> {
          for (const written of ["0004-02-29", "0400-02-29", "2000-02-29", "0001-01-01", "9999-12-31"]) {
            const date = yield* decodeLocalDateFromString(written);
            expect(date.toISOString()).toBe(written);
          }
        })
      );
    });

    describe("encoding", () => {
      it.effect(
        "encodes LocalDate to ISO string",
        Effect.fnUntraced(function* () {
          const date = LocalDate.make({ year: 2024, month: 6, day: 15 });
          const encoded = yield* encodeLocalDateFromString(date);
          expect(encoded).toBe("2024-06-15");
        })
      );

      it.effect(
        "pads year, month, and day correctly",
        Effect.fnUntraced(function* () {
          const date1 = LocalDate.make({ year: 999, month: 1, day: 1 });
          const encoded1 = yield* encodeLocalDateFromString(date1);
          expect(encoded1).toBe("0999-01-01");

          const date2 = LocalDate.make({ year: 99, month: 2, day: 5 });
          const encoded2 = yield* encodeLocalDateFromString(date2);
          expect(encoded2).toBe("0099-02-05");
        })
      );
    });

    describe("round-trip", () => {
      it.effect(
        "decode then encode returns original string",
        Effect.fnUntraced(function* () {
          const original = "2024-06-15";
          const decoded = yield* decodeLocalDateFromString(original);
          const encoded = yield* encodeLocalDateFromString(decoded);
          expect(encoded).toBe(original);
        })
      );

      it.effect(
        "encode then decode returns equal LocalDate",
        Effect.fnUntraced(function* () {
          const original = LocalDate.make({ year: 2024, month: 6, day: 15 });
          const encoded = yield* encodeLocalDateFromString(original);
          const decoded = yield* decodeLocalDateFromString(encoded);
          expect(Equal.equals(original, decoded)).toBe(true);
        })
      );
    });

    describe("use in S.Struct", () => {
      it.effect(
        "decodes struct with date string fields",
        Effect.fnUntraced(function* () {
          const params = yield* decodeTestParams({
            startDate: "2024-01-01",
            endDate: "2024-12-31",
          });
          expect(params.startDate.year).toBe(2024);
          expect(params.startDate.month).toBe(1);
          expect(params.endDate.month).toBe(12);
        })
      );

      it.effect(
        "encodes struct back to string fields",
        Effect.fnUntraced(function* () {
          const params = {
            startDate: LocalDate.make({ year: 2024, month: 1, day: 1 }),
            endDate: LocalDate.make({ year: 2024, month: 12, day: 31 }),
          };
          const encoded = yield* encodeTestParams(params);
          expect(encoded.startDate).toBe("2024-01-01");
          expect(encoded.endDate).toBe("2024-12-31");
        })
      );
    });

    describe("use with S.optionalKey", () => {
      it.effect(
        "decodes with optional date present",
        Effect.fnUntraced(function* () {
          const params = yield* decodeOptionalDateParams({
            requiredDate: "2024-06-15",
            optionalDate: "2024-12-31",
          });
          expect(params.requiredDate.month).toBe(6);
          expect(params.optionalDate?.month).toBe(12);
        })
      );

      it.effect(
        "decodes with optional date absent",
        Effect.fnUntraced(function* () {
          const params = yield* decodeOptionalDateParams({
            requiredDate: "2024-06-15",
          });
          expect(params.requiredDate.month).toBe(6);
          expect(params.optionalDate).toBeUndefined();
        })
      );
    });
  });
});
