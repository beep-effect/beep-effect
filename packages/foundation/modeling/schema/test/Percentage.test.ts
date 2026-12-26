import { HUNDRED, Percentage, ZERO } from "@beep/schema/Percentage";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as S from "effect/Schema";

describe("Percentage", () => {
  it("accepts both bounds and refuses values outside them", () => {
    const isPercentage = S.is(Percentage);

    expect(ZERO).toBe(0);
    expect(HUNDRED).toBe(100);
    expect(isPercentage(ZERO)).toBe(true);
    expect(isPercentage(50.5)).toBe(true);
    expect(isPercentage(HUNDRED)).toBe(true);
    expect(isPercentage(-1)).toBe(false);
    expect(isPercentage(101)).toBe(false);
  });
});
