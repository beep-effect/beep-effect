import { it } from "@beep/test-runner";
import { O } from "@beep/utils";
import { thunk0, thunkEmptyStr, thunkFalse, thunkTrue } from "@beep/utils/thunk";
import { describe, expect, expectTypeOf } from "@effect/vitest";

describe("@beep/utils literal fallbacks", () => {
  it("preserves literal types in named constant thunks", () => {
    expectTypeOf(thunkFalse).returns.toEqualTypeOf<false>();
    expectTypeOf(thunkTrue).returns.toEqualTypeOf<true>();
    expectTypeOf(thunkEmptyStr).returns.toEqualTypeOf<"">();
    expectTypeOf(thunk0).returns.toEqualTypeOf<0>();
    expect([thunkFalse(), thunkTrue(), thunkEmptyStr(), thunk0()]).toEqual([false, true, "", 0]);
  });
});

describe("@beep/utils O.getSomesStruct", () => {
  it("omits None fields and unwraps Some fields", () => {
    const result = O.getSomesStruct({
      id: O.some(1),
      name: O.none<string>(),
    });

    expect(result).toEqual({ id: 1 });
    expect("name" in result).toBe(false);
    expectTypeOf(result).toEqualTypeOf<{
      id?: number;
      name?: string;
    }>();
  });

  it("preserves explicitly present undefined values", () => {
    const result = O.getSomesStruct({
      value: O.some(undefined),
    });

    expect(result).toEqual({ value: undefined });
    expect("value" in result).toBe(true);
    expectTypeOf(result).toEqualTypeOf<{
      value?: undefined;
    }>();
  });
});
