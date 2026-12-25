import * as Epistemic from "@beep/shared-domain/identity/Epistemic";
import * as LawPractice from "@beep/shared-domain/identity/LawPractice";
import * as Shared from "@beep/shared-domain/identity/Shared";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { cast } from "effect/Function";
import * as S from "effect/Schema";
import { hasFunctionStatic } from "./StaticProbes.ts";
import type * as EntityId from "@beep/shared-domain/entity/EntityId";

type IdentitySpec = {
  readonly brand: string;
  readonly description: string;
  readonly entityType: string;
  readonly label: string;
  readonly name: string;
  readonly resource: string;
  readonly schema: EntityId.EntityId<string, string, string, string, string, string>;
  readonly slice: string;
  readonly tableName: string;
};

const specs = [
  {
    brand: "EpistemicCandidateClaimId",
    description: "Identifier for a candidate claim entity.",
    entityType: "EpistemicCandidateClaim",
    label: "Epistemic.CandidateClaimId",
    name: "candidate_claim",
    resource: "epistemic.candidate_claim",
    schema: Epistemic.CandidateClaimId,
    slice: "epistemic",
    tableName: "epistemic_candidate_claim",
  },
  {
    brand: "LawPracticeMatterId",
    description: "Identifier for a law-practice matter entity.",
    entityType: "LawPracticeMatter",
    label: "LawPractice.MatterId",
    name: "matter",
    resource: "law_practice.matter",
    schema: LawPractice.MatterId,
    slice: "law_practice",
    tableName: "law_practice_matter",
  },
  {
    brand: "SharedUserId",
    description: "Identifier for a shared-kernel user entity.",
    entityType: "SharedUser",
    label: "Shared.UserId",
    name: "user",
    resource: "shared.user",
    schema: Shared.UserId,
    slice: "shared",
    tableName: "shared_user",
  },
] satisfies ReadonlyArray<IdentitySpec>;

const expectFailure = Effect.fn("expectFailure")(function* <A, E>(effect: Effect.Effect<A, E, never>) {
  const exit = yield* Effect.exit(effect);
  exit.pipe(Exit.isFailure, assertTrue);
});
const codecStaticKeys = [
  "decodeEffect",
  "decodeUnknownEffect",
  "decodeUnknownOption",
  "decodeUnknownSync",
  "encodeEffect",
  "encodeUnknownEffect",
  "is",
];

describe("identity namespaces", () => {
  it("expose deterministic entity-id metadata", () => {
    for (const spec of specs) {
      expect(spec.schema.brand, spec.label).toBe(spec.brand);
      expect(spec.schema.entityType, spec.label).toBe(spec.entityType);
      expect(spec.schema.resource, spec.label).toBe(spec.resource);
      expect(spec.schema.slice, spec.label).toBe(spec.slice);
      expect(spec.schema.tableName, spec.label).toBe(spec.tableName);
      expect(spec.schema.definition.description, spec.label).toBe(spec.description);
      expect(spec.schema.definition.name, spec.label).toBe(spec.name);
    }
  });

  it("carry no codec statics: codecs are effect/Schema free functions", () => {
    for (const spec of specs) {
      for (const key of codecStaticKeys) {
        assertFalse(hasFunctionStatic(spec.schema, key), `${spec.label}.${key}`);
      }
      assertTrue(S.is(spec.schema)(1), spec.label);
    }
  });

  it.effect(
    "decode positive integer ids and reject invalid ids",
    Effect.fnUntraced(function* () {
      for (const spec of specs) {
        const decode = S.decodeUnknownEffect(spec.schema);

        const decoded1 = yield* decode(1);
        expect(decoded1, spec.label).toBe(1);
        assertTrue(spec.schema.equivalence(cast(1), cast(1)), spec.label);
        assertFalse(spec.schema.equivalence(cast(1), cast(2)), spec.label);
        yield* expectFailure(decode(0));
      }
    })
  );

  describe("round-trips schema-derived ids for every identity namespace", () => {
    for (const spec of specs) {
      const decode = S.decodeEffect(spec.schema);
      const encode = S.encodeEffect(spec.schema);
      it.effect.prop(
        spec.label,
        [spec.schema],
        Effect.fnUntraced(function* ([id]) {
          const decoded = yield* decode(id);
          const encoded = yield* encode(decoded);

          expect(encoded, spec.label).toBe(id);
          assertTrue(spec.schema.equivalence(cast(decoded), cast(id)), spec.label);

          return true;
        }),
        { arbitrary: fcRuns(10) }
      );
    }
  });
});
