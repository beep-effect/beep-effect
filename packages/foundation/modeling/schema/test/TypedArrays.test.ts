import { fcRuns } from "@beep/fc-runs";
import { Float16Arr, Float16ArrayFromArray } from "@beep/schema/Float16Array";
import { Float64Arr, Float64ArrayFromArray } from "@beep/schema/Float64Array";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const decodeFloat16Arr = S.decodeUnknownEffect(Float16Arr);
const decodeFloat16ArrayFromArray = S.decodeUnknownEffect(Float16ArrayFromArray);
const decodeFloat64Arr = S.decodeUnknownEffect(Float64Arr);
const decodeFloat64ArrayFromArray = S.decodeUnknownEffect(Float64ArrayFromArray);
const decodeUnknownFloat16ArrayFromArray = S.decodeUnknownEffect(Float16ArrayFromArray);
const decodeUnknownFloat64ArrayFromArray = S.decodeUnknownEffect(Float64ArrayFromArray);
const encodeFloat16ArrayFromArray = S.encodeEffect(Float16ArrayFromArray);
const encodeFloat64ArrayFromArray = S.encodeEffect(Float64ArrayFromArray);

describe("Float16Array schemas", () => {
  it.effect(
    "accepts native Float16Array instances",
    Effect.fnUntraced(function* () {
      const value = new Float16Array([1, 2, 3]);

      const decodedFloat16Arr = yield* decodeFloat16Arr(value);
      expect(decodedFloat16Arr).toBe(value);
    })
  );

  it.effect(
    "round-trips numeric arrays through Float16Array instances",
    Effect.fnUntraced(function* () {
      const value = yield* decodeFloat16ArrayFromArray([1, 2, 3]);
      const encoded = yield* encodeFloat16ArrayFromArray(value);

      expect(value).toBeInstanceOf(Float16Array);
      expect(A.fromIterable(value)).toEqual([1, 2, 3]);
      expect(encoded).toEqual([1, 2, 3]);
    })
  );

  it.effect.prop(
    "derives Float16Array instances from the source schema arbitrary",
    [Arbitrary.schema(Float16ArrayFromArray)],
    Effect.fnUntraced(function* ([value]) {
      expect(value).toBeInstanceOf(Float16Array);
      const encodedFloat16ArrayFromArray = yield* encodeFloat16ArrayFromArray(value);
      const decoded = yield* decodeUnknownFloat16ArrayFromArray(encodedFloat16ArrayFromArray);
      expect(decoded).toBeInstanceOf(Float16Array);
      expect(A.fromIterable(decoded)).toEqual(A.fromIterable(value));

      return true;
    }),
    { arbitrary: fcRuns(25) }
  );
});

describe("Float64Array schemas", () => {
  it.effect(
    "accepts native Float64Array instances",
    Effect.fnUntraced(function* () {
      const value = new Float64Array([1, 2, 3]);

      const decodedFloat64Arr = yield* decodeFloat64Arr(value);
      expect(decodedFloat64Arr).toBe(value);
    })
  );

  it.effect(
    "round-trips numeric arrays through Float64Array instances",
    Effect.fnUntraced(function* () {
      const value = yield* decodeFloat64ArrayFromArray([1, 2, 3]);
      const encoded = yield* encodeFloat64ArrayFromArray(value);

      expect(value).toBeInstanceOf(Float64Array);
      expect(A.fromIterable(value)).toEqual([1, 2, 3]);
      expect(encoded).toEqual([1, 2, 3]);
    })
  );

  it.effect.prop(
    "derives Float64Array instances from the source schema arbitrary",
    [Arbitrary.schema(Float64ArrayFromArray)],
    Effect.fnUntraced(function* ([value]) {
      expect(value).toBeInstanceOf(Float64Array);
      const encodedFloat64ArrayFromArray = yield* encodeFloat64ArrayFromArray(value);
      const decoded = yield* decodeUnknownFloat64ArrayFromArray(encodedFloat64ArrayFromArray);
      expect(decoded).toBeInstanceOf(Float64Array);
      expect(A.fromIterable(decoded)).toEqual(A.fromIterable(value));

      return true;
    }),
    { arbitrary: fcRuns(25) }
  );
});
