import { CspDirectives } from "@beep/schema/Csp";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const decodeUnknownCspDirectivesEffect = S.decodeUnknownEffect(CspDirectives);
const encodeCspDirectivesEffect = S.encodeEffect(CspDirectives);

describe("CspDirectives", () => {
  {
    const arbitrary = Arbitrary.schema(CspDirectives);
    it.effect.prop(
      "round-trips schema-derived directive-field samples through encode/decode",
      [arbitrary],
      Effect.fnUntraced(function* ([directives]) {
        const encoded = yield* encodeCspDirectivesEffect(directives);
        const decoded = yield* decodeUnknownCspDirectivesEffect(encoded);
        const encodedCspDirectivesEffect = yield* encodeCspDirectivesEffect(decoded);
        expect(encodedCspDirectivesEffect).toEqual(encoded);

        return true;
      }),
      { arbitrary: fcRuns(25) }
    );
  }

  it("still supports mapFields after the S.Class conversion", () => {
    expect(typeof CspDirectives.mapFields).toBe("function");
  });
});
