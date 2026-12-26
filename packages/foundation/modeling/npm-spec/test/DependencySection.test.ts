import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { DependencyField, DependencyKind } from "@beep/npm-spec/DependencySection";
import { assert, describe, it } from "@effect/vitest";
import { assertFalse } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

describe("DependencySection", () => {
  it.effect("DependencyKind schema accepts the four kinds and rejects a field name", () =>
    Effect.gen(function* () {
      for (const kind of ["prod", "dev", "peer", "optional"]) {
        const value = yield* S.decodeUnknownEffect(DependencyKind)(kind);
        assert.strictEqual(value, kind);
      }
      const error = yield* Effect.flip(S.decodeUnknownEffect(DependencyKind)("dependencies"));
      assert.strictEqual(error._tag, "SchemaError");
    })
  );

  it.effect("DependencyField schema accepts the four field names and rejects a kind", () =>
    Effect.gen(function* () {
      for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        const value1 = yield* S.decodeUnknownEffect(DependencyField)(field);
        assert.strictEqual(value1, field);
      }
      const error = yield* Effect.flip(S.decodeUnknownEffect(DependencyField)("prod"));
      assert.strictEqual(error._tag, "SchemaError");
    })
  );

  it.prop(
    "no kind is a field name and no field name is a kind",
    [Arbitrary.schema(DependencyKind), Arbitrary.schema(DependencyField)],
    ([kind, field]) => {
      assertFalse(S.is(DependencyField)(kind));
      assertFalse(S.is(DependencyKind)(field));
    },
    { arbitrary: fcRuns(100) }
  );
});
