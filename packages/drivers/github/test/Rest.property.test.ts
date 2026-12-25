import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { PageOptions, RequestExtras } from "@beep/github/Rest";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };
const roundTrips = <T, E>(name: string, schema: S.Codec<T, E>): void => {
  it.effect.prop(
    `${name} preserves values and encoded output through encode/decode`,
    [Arbitrary.schema(schema)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(schema)(value);
        const decoded = yield* S.decodeEffect(schema)(encoded);
        assert.isTrue(S.toEquivalence(schema)(decoded, value));
        const value1 = yield* S.encodeEffect(schema)(decoded);
        assert.deepStrictEqual(value1, encoded);
      }),
    runs
  );
};

describe("Rest schema property floor", () => {
  roundTrips("PageOptions", PageOptions);
});

describe("RequestExtras", () => {
  it.effect("accepts a header record and refuses any other header value", () =>
    Effect.gen(function* () {
      const headers = { "x-github-api-version": "2022-11-28" };
      const extras = yield* S.decodeUnknownEffect(RequestExtras)({ headers });
      const error = yield* Effect.flip(S.decodeUnknownEffect(RequestExtras)({ headers: "2022-11-28" }));
      assert.deepStrictEqual(extras.headers, headers);
      assert.strictEqual(error._tag, "SchemaError");
    })
  );
});
