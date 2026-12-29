import { IsoDateTimeString } from "@beep/skill-contract";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const decode = S.decodeUnknownEffect(IsoDateTimeString);
const encode = S.encodeEffect(IsoDateTimeString);

describe("IsoDateTimeString", () => {
  it.effect("trims the text and keeps its precision as written", () =>
    Effect.gen(function* () {
      const decoded = yield* decode(" 2026-08-24T00:00:00Z ");
      expect(decoded).toBe("2026-08-24T00:00:00Z");
      const encoded = yield* encode(decoded);
      expect(encoded).toBe("2026-08-24T00:00:00Z");
    })
  );

  it.effect("rejects blank text and text that is not a datetime", () =>
    Effect.gen(function* () {
      const blank = yield* Effect.flip(decode("  "));
      expect(blank.message).toContain("String must not be empty");
      const malformed = yield* Effect.exit(decode("not-a-timestamp"));
      expect(malformed._tag).toBe("Failure");
    })
  );

  it.effect.prop(
    "generates datetime text that decodes to itself",
    [Arbitrary.schema(IsoDateTimeString)],
    ([candidate]) =>
      Effect.gen(function* () {
        const decoded = yield* decode(candidate);
        expect(decoded).toBe(candidate);
      }),
    { arbitrary: fcRuns(25) }
  );
});
