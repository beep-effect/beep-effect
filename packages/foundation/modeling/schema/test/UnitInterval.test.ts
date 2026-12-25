import { fcRuns } from "@beep/fc-runs";
import { complement, isUnitInterval, ONE, UnitInterval, ZERO } from "@beep/schema/UnitInterval";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";

describe("UnitInterval", () => {
  it("accepts both bounds and refuses values outside them", () => {
    expect(isUnitInterval(ZERO)).toBe(true);
    expect(isUnitInterval(0.5)).toBe(true);
    expect(isUnitInterval(ONE)).toBe(true);
    expect(isUnitInterval(-0.01)).toBe(false);
    expect(isUnitInterval(1.01)).toBe(false);
    expect(isUnitInterval(Number.NaN)).toBe(false);
  });

  it("swaps the bounds and keeps the midpoint", () => {
    expect(complement(ZERO)).toBe(ONE);
    expect(complement(ONE)).toBe(ZERO);
    expect(complement(UnitInterval.make(0.5))).toBe(0.5);
  });

  it.prop(
    "keeps every complement inside the interval",
    [Arbitrary.schema(UnitInterval)],
    ([value]) => {
      expect(isUnitInterval(complement(value))).toBe(true);

      return true;
    },
    { arbitrary: fcRuns(50) }
  );
});
