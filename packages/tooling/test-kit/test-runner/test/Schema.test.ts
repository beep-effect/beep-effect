import { assertSchemaArbitraryDecodesToSelf, fcRuns } from "@beep/test-runner";
import { describe, expect, it } from "@effect/vitest";
import * as S from "effect/Schema";

describe("schema test helpers", () => {
  it.prop(
    "accepts schema inputs and nested run options",
    [S.Literal("ready")],
    ([status]) => {
      expect(status).toBe("ready");
    },
    { arbitrary: fcRuns(5) }
  );

  it("fails when a generated type value cannot decode through the codec", () => {
    expect(() => assertSchemaArbitraryDecodesToSelf(S.FiniteFromString, { runs: 1, seed: 42 })).toThrow();
  });

  it("asserts that schema-derived arbitrary values decode to themselves", () => {
    assertSchemaArbitraryDecodesToSelf(S.Literal("ready"), { runs: 5 });
    assertSchemaArbitraryDecodesToSelf()(S.Literal("ready"));
  });

  it("supports object-valued class schemas", () => {
    class ExamplePayload extends S.Opaque<ExamplePayload, { readonly brand: unique symbol }>()(
      S.Struct({
        count: S.tag(1),
        status: S.tag("ready"),
      }).annotate({ identifier: "ExamplePayload" })
    ) {}

    assertSchemaArbitraryDecodesToSelf(ExamplePayload, { runs: 5 });
  });
});
