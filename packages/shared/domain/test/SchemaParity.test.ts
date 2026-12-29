import * as EntityId from "@beep/shared-domain/entity/EntityId";
import * as ClaimLifecycle from "@beep/shared-domain/values/ClaimLifecycle";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertSuccess, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const testSchemaDecodesToSelf = <Schema extends S.Codec<unknown>>(name: string, schema: Schema, runs = 25) => {
  const decode = S.decodeUnknownEffect(schema);
  const equivalent = S.toEquivalence(schema);
  const isValue = S.is(schema);
  it.effect.prop(
    name,
    [schema],
    Effect.fnUntraced(function* ([value]) {
      const decoded = yield* decode(value);
      assertTrue(isValue(value) && equivalent(decoded, value));
    }),
    { arbitrary: fcRuns(runs) }
  );
};

describe("shared-domain schema parity", () => {
  it("keeps literal-kit member guards while adding decode statics", () => {
    assertTrue(ClaimLifecycle.ClaimLifecycle.is.admitted("admitted"));
    assertSuccess(S.decodeResult(ClaimLifecycle.ClaimLifecycle)("candidate"), "candidate");
  });

  describe("round-trips schema-derived values through absorbed invariants", () => {
    testSchemaDecodesToSelf("EntityId.EntityIdValue decodes to self", EntityId.EntityIdValue);
    testSchemaDecodesToSelf("ClaimLifecycle.ClaimLifecycle decodes to self", ClaimLifecycle.ClaimLifecycle);
    testSchemaDecodesToSelf(
      "ClaimLifecycle.ClaimLifecycleTransition decodes to self",
      ClaimLifecycle.ClaimLifecycleTransition
    );
  });

  it("keeps entity-id value statics colocated on the schema", () => {
    assertTrue(S.is(EntityId.EntityIdValue)(EntityId.EntityIdValue.make(1)));
    expect(Result.getOrThrow(S.decodeResult(EntityId.EntityIdValue)(1))).toBe(EntityId.EntityIdValue.make(1));
    S.decodeOption(EntityId.EntityIdValue)(1).pipe(O.isSome, assertTrue);
  });
});
