import { docketDayInZone } from "@beep/law-practice-use-cases/DailyNotice";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

const chicago = DateTime.zoneMakeNamedUnsafe("America/Chicago");
const eveningInChicago = DateTime.makeUnsafe("2030-01-10T03:30:00Z");

describe("docketDayInZone", () => {
  it("dates an instant to the day it is at the practice, not to the UTC day", () => {
    expect(docketDayInZone(eveningInChicago, chicago).toISOString()).toBe("2030-01-09");
    expect(docketDayInZone(DateTime.zoneMakeNamedUnsafe("UTC"))(eveningInChicago).toISOString()).toBe("2030-01-10");
  });

  it("moves to the next day at local midnight, in summer time too", () => {
    expect(docketDayInZone(DateTime.makeUnsafe("2030-01-10T06:00:00Z"), chicago).toISOString()).toBe("2030-01-10");
    expect(docketDayInZone(DateTime.makeUnsafe("2030-07-10T04:59:59Z"), chicago).toISOString()).toBe("2030-07-09");
    expect(docketDayInZone(DateTime.makeUnsafe("2030-07-10T05:00:00Z"), chicago).toISOString()).toBe("2030-07-10");
  });
});
