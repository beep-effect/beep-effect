import { AnnotationOptions } from "@beep/cli-kit/Doc";
import { AnnotationLevel, GithubAnnotationProperties } from "@beep/cli-kit/GithubAnnotation";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };

const roundTrip = <T, E>(name: string, schema: S.Codec<T, E>): void => {
  it.effect.prop(
    `${name} encodes and decodes without failure or loss`,
    [Arbitrary.schema(schema)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(schema)(value);
        const decoded = yield* S.decodeEffect(schema)(encoded);
        assertTrue(S.toEquivalence(schema)(decoded, value));
        const value1 = yield* S.encodeEffect(schema)(decoded);
        assert.deepStrictEqual(value1, encoded);
      }),
    runs
  );
};
roundTrip("AnnotationLevel", AnnotationLevel);
roundTrip("GithubAnnotationProperties", GithubAnnotationProperties);

it("annotation options reuse the metadata fields and preserve severity order and absent properties", () => {
  assert.deepStrictEqual(AnnotationLevel.literals, ["error", "warning", "notice"]);
  for (const key of ["level", "file", "line", "col", "endLine", "endColumn", "title"] as const) {
    assert.strictEqual(AnnotationOptions.fields[key], GithubAnnotationProperties.fields[key]);
  }
  assert.isTrue(S.is(GithubAnnotationProperties)({ level: "notice" }));
  assert.isFalse(S.is(GithubAnnotationProperties)({ level: "notice", file: undefined }));
});
