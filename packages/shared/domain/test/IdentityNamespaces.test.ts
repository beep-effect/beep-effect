import * as Epistemic from "@beep/shared-domain/identity/Epistemic";
import * as LawPractice from "@beep/shared-domain/identity/LawPractice";
import * as Shared from "@beep/shared-domain/identity/Shared";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as S from "effect/Schema";

const specs = [
  { label: "Epistemic.CandidateClaimId", schema: Epistemic.CandidateClaimId },
  { label: "LawPractice.MatterId", schema: LawPractice.MatterId },
  { label: "Shared.UserId", schema: Shared.UserId },
];

const expectFailure = Effect.fn("expectFailure")(function* <A, E>(effect: Effect.Effect<A, E, never>) {
  const exit = yield* Effect.exit(effect);
  exit.pipe(Exit.isFailure, assertTrue);
});

describe("identity namespaces", () => {
  it.effect(
    "decode positive integer ids and reject invalid ids",
    Effect.fnUntraced(function* () {
      for (const spec of specs) {
        const decode = S.decodeUnknownEffect(spec.schema);
        const equivalent = S.toEquivalence<number>(spec.schema);

        const decoded1 = yield* decode(1);
        expect(decoded1, spec.label).toBe(1);
        assertTrue(equivalent(spec.schema.make(1), spec.schema.make(1)), spec.label);
        assertFalse(equivalent(spec.schema.make(1), spec.schema.make(2)), spec.label);
        yield* expectFailure(decode(0));
      }
    })
  );

  describe("round-trips schema-derived ids for every identity namespace", () => {
    for (const spec of specs) {
      const decode = S.decodeEffect(spec.schema);
      const encode = S.encodeEffect(spec.schema);
      const equivalent = S.toEquivalence<number>(spec.schema);
      it.effect.prop(
        spec.label,
        [spec.schema],
        Effect.fnUntraced(function* ([id]) {
          const decoded = yield* decode(id);
          const encoded = yield* encode(decoded);

          expect(encoded, spec.label).toBe(id);
          assertTrue(equivalent(decoded, id), spec.label);

          return true;
        }),
        { arbitrary: fcRuns(10) }
      );
    }
  });
});
