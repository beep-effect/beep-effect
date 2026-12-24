import {
  PracticeKgDocumentToolRow,
  PracticeKgEmailToolRow,
  PracticeKgFamilyToolRow,
  PracticeKgGraphToolRow,
  PracticeKgToolkit,
} from "@beep/law-practice-use-cases/server";
import { EffectOutput } from "@beep/law-practice-use-cases/test";
import { Fn } from "@beep/schema";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as S from "effect/Schema";

const CountOutput = EffectOutput<number, string>();
const isCountOutput = S.is(CountOutput);
const decodeUnknownCountOutput = S.decodeUnknownEffect(CountOutput);
const encodeCountOutput = S.encodeEffect(CountOutput);
const IncrementPort = Fn({ input: S.Finite, output: EffectOutput<number>() });
const increment = IncrementPort.implementSync((count) => Effect.succeed(count + 1));

const assertArbitraryValueDecodesToSelf = Effect.fn("SchemaParityTest.assertArbitraryValueDecodesToSelf")(function* <
  Schema extends S.Codec<unknown>,
>(schema: Schema, value: Schema["Type"]) {
  const decode = S.decodeUnknownEffect(schema);
  const equivalent = S.toEquivalence(schema);
  const isValue = S.is(schema);
  const decoded = yield* decode(value);
  assertTrue(isValue(value) && equivalent(decoded, value));
});

describe("@beep/law-practice-use-cases schema parity", () => {
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgDocumentToolRow)",
    [Arbitrary.schema(PracticeKgDocumentToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgDocumentToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgEmailToolRow)",
    [Arbitrary.schema(PracticeKgEmailToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgEmailToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgFamilyToolRow)",
    [Arbitrary.schema(PracticeKgFamilyToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgFamilyToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgGraphToolRow)",
    [Arbitrary.schema(PracticeKgGraphToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgGraphToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it("composes the ten-tool practice surface", () => {
    expect(R.keys(PracticeKgToolkit.tools)).toHaveLength(10);
  });

  it("accepts only Effect values as a port output", () => {
    Effect.succeed(1).pipe(isCountOutput, assertTrue);
    Effect.fail("unavailable").pipe(isCountOutput, assertTrue);
    expect(isCountOutput(1), "the guard checks the runtime value and never runs it, so a non-effect is rejected").toBe(
      false
    );
    expect(isCountOutput(globalThis.Promise.resolve(1))).toBe(false);
    expect(isCountOutput(undefined)).toBe(false);
  });

  it.effect("decodes and encodes a port output by reference", () =>
    Effect.gen(function* () {
      const program = Effect.succeed(1);
      const decodedUnknownCountOutput = yield* decodeUnknownCountOutput(program);
      expect(decodedUnknownCountOutput).toBe(program);
      const encodedCountOutput = yield* encodeCountOutput(program);
      expect(encodedCountOutput).toBe(program);
      const rejected = yield* Effect.exit(decodeUnknownCountOutput("not-an-effect"));
      expect(rejected._tag).toBe("Failure");
    })
  );

  it.effect("validates a port implementation's Effect output", () =>
    Effect.gen(function* () {
      const increment3 = yield* increment(1);
      expect(increment3).toBe(2);
    })
  );
});
