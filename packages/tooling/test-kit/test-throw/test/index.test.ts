import { throwInTest } from "@beep/test-throw";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("@beep/test-throw", () => {
  it.effect("throws what it is given, an Error or any other value", () =>
    Effect.sync(() => {
      const failure = new Error("renderer failed");
      expect(() => throwInTest(failure)).toThrow(failure);
      expect(() => throwInTest("renderer failed")).toThrow("renderer failed");
    })
  );
});
