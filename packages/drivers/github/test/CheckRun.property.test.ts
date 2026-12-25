import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { CheckConclusion } from "@beep/github/CheckRun";
import { assert, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };

it.effect.prop(
  "CheckConclusion preserves every encoded value",
  [Arbitrary.schema(CheckConclusion)],
  ([value]) =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(CheckConclusion)(value);
      const decoded = yield* S.decodeEffect(CheckConclusion)(encoded);
      assert.isTrue(S.toEquivalence(CheckConclusion)(decoded, value));
      const value1 = yield* S.encodeEffect(CheckConclusion)(decoded);
      assert.deepStrictEqual(value1, encoded);
    }),
  runs
);
