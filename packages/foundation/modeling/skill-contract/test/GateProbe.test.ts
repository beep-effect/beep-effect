import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("Gate probe", () => {
  it.effect("fails on purpose", () => Effect.sync(() => expect(1).toBe(2)));
});
