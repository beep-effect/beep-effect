import { NotInteractive } from "@beep/cli-kit/NotInteractive";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };

it.effect.prop(
  "NotInteractive encodes and decodes without failure or loss",
  [Arbitrary.schema(NotInteractive)],
  ([value]) =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(NotInteractive)(value);
      const decoded = yield* S.decodeEffect(NotInteractive)(encoded);
      assertTrue(S.toEquivalence(NotInteractive)(decoded, value));
      const value1 = yield* S.encodeEffect(NotInteractive)(decoded);
      assert.deepStrictEqual(value1, encoded);
    }),
  runs
);

it.effect.prop(
  "guidance survives attempted message rewrites",
  [Arbitrary.schema(S.String)],
  ([message]) =>
    Effect.sync(() => {
      const error = NotInteractive.make({});
      const guidance = error.message;
      error.message = message;
      assert.strictEqual(error.message, guidance);
    }),
  runs
);
