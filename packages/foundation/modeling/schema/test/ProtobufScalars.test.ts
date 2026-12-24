import { fcRuns } from "@beep/fc-runs";
import { Double } from "@beep/schema/Double";
import { Float } from "@beep/schema/Float";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as S from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";

const decodeUnknownDouble = S.decodeUnknownEffect(Double);
const decodeUnknownFloat = S.decodeUnknownEffect(Float);
const isDouble2 = S.is(Double);
const isFloat2 = S.is(Float);

const floatMinimum = -3.4028234663852886e38;
const floatMaximum = 3.4028234663852886e38;

const isProtobufFloatValue = (value: number) =>
  globalThis.Number.isNaN(value) ||
  value === globalThis.Number.POSITIVE_INFINITY ||
  value === globalThis.Number.NEGATIVE_INFINITY ||
  (globalThis.Number.isFinite(value) && value >= floatMinimum && value <= floatMaximum);

describe("protobuf scalar schemas", () => {
  describe("protobuf floating-point scalar schemas", () => {
    it.effect(
      "accepts protobuf float and double boundaries",
      Effect.fnUntraced(function* () {
        const decodedUnknownFloat = yield* decodeUnknownFloat(floatMinimum);
        expect(decodedUnknownFloat).toBe(floatMinimum);
        const decodedUnknownFloat1 = yield* decodeUnknownFloat(0.5);
        expect(decodedUnknownFloat1).toBe(0.5);
        const decodedUnknownFloat2 = yield* decodeUnknownFloat(floatMaximum);
        expect(decodedUnknownFloat2).toBe(floatMaximum);
        const decodedUnknownFloat3 = yield* decodeUnknownFloat(globalThis.Number.NaN);
        expect(globalThis.Number.isNaN(decodedUnknownFloat3)).toBe(true);
        const decodedUnknownFloat4 = yield* decodeUnknownFloat(globalThis.Number.POSITIVE_INFINITY);
        expect(decodedUnknownFloat4).toBe(globalThis.Number.POSITIVE_INFINITY);
        const decodedUnknownFloat5 = yield* decodeUnknownFloat(globalThis.Number.NEGATIVE_INFINITY);
        expect(decodedUnknownFloat5).toBe(globalThis.Number.NEGATIVE_INFINITY);
        const decodedUnknownDouble = yield* decodeUnknownDouble(-globalThis.Number.MAX_VALUE);
        expect(decodedUnknownDouble).toBe(-globalThis.Number.MAX_VALUE);
        const decodedUnknownDouble6 = yield* decodeUnknownDouble(globalThis.Number.MAX_VALUE);
        expect(decodedUnknownDouble6).toBe(globalThis.Number.MAX_VALUE);
        const decodedUnknownDouble7 = yield* decodeUnknownDouble(globalThis.Number.NaN);
        expect(globalThis.Number.isNaN(decodedUnknownDouble7)).toBe(true);
        const decodedUnknownDouble8 = yield* decodeUnknownDouble(globalThis.Number.POSITIVE_INFINITY);
        expect(decodedUnknownDouble8).toBe(globalThis.Number.POSITIVE_INFINITY);
        const decodedUnknownDouble9 = yield* decodeUnknownDouble(globalThis.Number.NEGATIVE_INFINITY);
        expect(decodedUnknownDouble9).toBe(globalThis.Number.NEGATIVE_INFINITY);
      })
    );

    it.effect(
      "rejects overflowing finite float values and non-number floating-point inputs",
      Effect.fnUntraced(function* () {
        const exit10 = yield* Effect.exit(decodeUnknownFloat(floatMaximum * 2));
        pipe(exit10, Exit.isFailure, assertTrue);
        const exit11 = yield* Effect.exit(decodeUnknownFloat("NaN"));
        pipe(exit11, Exit.isFailure, assertTrue);
        const exit12 = yield* Effect.exit(decodeUnknownDouble("1.5"));
        pipe(exit12, Exit.isFailure, assertTrue);
      })
    );

    it.effect.prop(
      "derives protobuf float and double arbitraries from the schemas — Arbitrary.schema(Float)",
      [Arbitrary.schema(Float)],
      Effect.fnUntraced(function* ([value]) {
        expect(isFloat2(value)).toBe(true);
        expect(isProtobufFloatValue(value)).toBe(true);

        return true;
      }),
      { arbitrary: fcRuns(100) }
    );
    it.effect.prop(
      "derives protobuf float and double arbitraries from the schemas — Arbitrary.schema(Double)",
      [Arbitrary.schema(Double)],
      Effect.fnUntraced(function* ([value]) {
        expect(isDouble2(value)).toBe(true);
        expect(typeof value).toBe("number");

        return true;
      }),
      { arbitrary: fcRuns(100) }
    );
  });

  describe("protobuf generation representations", () => {
    for (const schema of [Double, Float]) {
      it.effect(
        `encodes finite and special values through the ${schema === Double ? "Double" : "Float"} generation link`,
        () =>
          Effect.gen(function* () {
            const annotations: S.Annotations.Declaration<unknown, []> | undefined = SchemaAST.toType(
              schema.ast
            ).annotations;
            const link = annotations?.toCodecArbitrary?.({ typeParameters: [], constraint: undefined });
            if (link === undefined || link.transformation._tag !== "Transformation")
              expect.unreachable("Missing generation transformation");
            const codec = S.make<S.Codec<number, unknown>>(
              SchemaAST.decodeTo(link.to, SchemaAST.toType(schema.ast), link.transformation)
            );
            for (const value of [0, 1.25, -1.25, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
              const encoded = yield* S.encodeEffect(codec)(value);
              expect(encoded).toBe(Number.isFinite(value) ? value : String(value));
              const value26 = yield* S.decodeUnknownEffect(codec)(encoded);
              expect(value26).toBe(value);
            }
          })
      );
      it.effect.prop(
        `round-trips generated values through the ${schema === Double ? "Double" : "Float"} generation link`,
        [Arbitrary.schema(schema)],
        Effect.fnUntraced(function* ([value]) {
          const annotations: S.Annotations.Declaration<unknown, []> | undefined = SchemaAST.toType(
            schema.ast
          ).annotations;
          const link = annotations?.toCodecArbitrary?.({ typeParameters: [], constraint: undefined });
          if (link === undefined || link.transformation._tag !== "Transformation")
            expect.unreachable("Missing generation transformation");
          const codec = S.make<S.Codec<number, unknown>>(
            SchemaAST.decodeTo(link.to, SchemaAST.toType(schema.ast), link.transformation)
          );

          const encoded = yield* S.encodeEffect(codec)(value);
          const value27 = yield* S.decodeUnknownEffect(codec)(encoded);
          expect(value27).toBe(value);
          return true;
        }),
        { arbitrary: fcRuns(100) }
      );
    }
  });
});
