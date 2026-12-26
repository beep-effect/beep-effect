import { isUnitInterval } from "@beep/schema/UnitInterval";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";

describe("UnitInterval", () => {
  it("accepts both bounds and refuses values outside them", () => {
    expect(isUnitInterval(0)).toBe(true);
    expect(isUnitInterval(0.5)).toBe(true);
    expect(isUnitInterval(1)).toBe(true);
    expect(isUnitInterval(-0.01)).toBe(false);
    expect(isUnitInterval(1.01)).toBe(false);
    expect(isUnitInterval(Number.NaN)).toBe(false);
  });
});
