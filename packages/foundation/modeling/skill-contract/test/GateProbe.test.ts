import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("Gate probe", () => {
  it.effect("recieves a value", () => Effect.sync(() => expect(1).toBe(1)));
});
