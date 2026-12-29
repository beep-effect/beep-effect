import { AppliedSettings, transformSecurityAndAnalysis } from "@beep/github/GitHubRepository";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };
it.effect.prop(
  "AppliedSettings encode/decode preserves both key lists",
  [Arbitrary.schema(AppliedSettings)],
  ([value]) =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(AppliedSettings)(value);
      const decoded = yield* S.decodeEffect(AppliedSettings)(encoded);
      assert.isTrue(S.toEquivalence(AppliedSettings)(decoded, value));
    }),
  runs
);
it.effect.prop(
  "security status normalization is idempotent and faithful to both accepted shapes",
  [Arbitrary.schema(S.Literals(["enabled", "disabled"]))],
  ([status]) =>
    Effect.sync(() => {
      const expected = { secret_scanning: { status } };
      const normalized = transformSecurityAndAnalysis({ secret_scanning: status });
      assert.deepStrictEqual(normalized, O.some(expected));
      assert.deepStrictEqual(O.flatMap(normalized, transformSecurityAndAnalysis), O.some(expected));
      assert.deepStrictEqual(transformSecurityAndAnalysis(expected), normalized);
    }),
  runs
);
