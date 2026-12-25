import { $SharedDomainId } from "@beep/identity/packages";
import * as DomainBarrel from "@beep/shared-domain";
import * as EntityId from "@beep/shared-domain/entity/EntityId";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertFalse, assertNone, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { cast } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { hasFunctionStatic, invokeStatic } from "./StaticProbes.ts";

const decodeUnknownEntityIdEntityIdValue = S.decodeUnknownEffect(EntityId.EntityIdValue);

const $I = $SharedDomainId.create("entity/test/EntityKernel");
const makeSharedId = EntityId.factory("shared", $I);
const DocumentId = makeSharedId("document");
const CustomDocumentId = makeSharedId("document", {
  brand: "CustomDocumentId",
  description: "Custom document id.",
  entityType: "CustomDocument",
  resource: "custom.document",
  tableName: "custom_document",
});

const decodeEffect = <Schema extends S.Top>(schema: Schema) => S.decodeUnknownEffect(schema);
const expectFailure = Effect.fn("expectFailure")(function* <A, E>(effect: Effect.Effect<A, E, never>) {
  const exit = yield* Effect.exit(effect);
  exit.pipe(Exit.isFailure, assertTrue);
});

describe("EntityId", () => {
  it.effect(
    "decodes generated entity ids and rejects invalid ids",
    Effect.fnUntraced(function* () {
      const decodedUnknownEntityIdEntityIdValue = yield* decodeUnknownEntityIdEntityIdValue(1);
      expect(decodedUnknownEntityIdEntityIdValue).toBe(1);
      const decodedUnknownEntityIdEntityIdValue1 = yield* decodeUnknownEntityIdEntityIdValue(2_147_483_647);
      expect(decodedUnknownEntityIdEntityIdValue1).toBe(2_147_483_647);
      yield* expectFailure(decodeUnknownEntityIdEntityIdValue(0));
      yield* expectFailure(decodeUnknownEntityIdEntityIdValue(2_147_483_648));
      yield* expectFailure(decodeUnknownEntityIdEntityIdValue(1.5));
    })
  );

  it.effect(
    "derives default metadata and schema statics",
    Effect.fnUntraced(function* () {
      expect(DocumentId.slice).toBe("shared");
      expect(DocumentId.tableName).toBe("shared_document");
      expect(DocumentId.resource).toBe("shared.document");
      expect(DocumentId.entityType).toBe("SharedDocument");
      expect(DocumentId.brand).toBe("SharedDocumentId");
      expect(DocumentId.definition.description).toBe("SharedDocument entity identifier.");
      assertTrue(DocumentId.equivalence(cast(1), cast(1)));
      assertFalse(DocumentId.equivalence(cast(1), cast(2)));
      const value = yield* decodeEffect(DocumentId)(1);
      expect(value).toBe(1);

      assertTrue(S.is(DocumentId)(1));
      assertFalse(S.is(DocumentId)(0));
      expect(Result.getOrThrow(S.decodeResult(DocumentId)(1))).toBe(1);
      S.decodeOption(DocumentId)(1).pipe(O.isSome, assertTrue);
      assertNone(S.decodeOption(DocumentId)(0));
      const decoded = yield* S.decodeEffect(DocumentId)(1);
      expect(decoded).toBe(1);
      const value2 = yield* S.encodeEffect(DocumentId)(decoded);
      expect(value2).toBe(1);
      assertTrue(DocumentId.equivalence(decoded, decoded));
      assertFalse(DocumentId.equivalence(decoded, cast(2)));
      expect(
        DocumentId.equivalence,
        "the canonical static is the schema's own memoized equivalence, not the curried dual(2, ...) wrapper"
      ).toBe(S.toEquivalence(DocumentId));
      invokeStatic(DocumentId, "equivalence").pipe(O.getOrThrow, P.isFunction, assertFalse);

      const Annotated = DocumentId.annotate({ description: "proof" });
      expect(Annotated).not.toBe(DocumentId);
      assertFalse(hasFunctionStatic(Annotated, "is"));
      assertFalse(hasFunctionStatic(Annotated, "decodeUnknownSync"));
      assertFalse(hasFunctionStatic(Annotated, "decodeUnknownEffect"));
      assertTrue(S.is(Annotated)(1));
      invokeStatic(Annotated, "equivalence", decoded, decoded).pipe(O.getOrThrow, assertTrue);
      expect(O.getOrThrow(invokeStatic(Annotated, "equivalence", decoded, 2))).toBe(false);
      invokeStatic(Annotated, "equivalence").pipe(O.getOrThrow, P.isFunction, assertFalse);
      const annotatedEquivalence: unknown = Reflect.get(Annotated, "equivalence");
      expect(annotatedEquivalence).toBe(DocumentId.equivalence);
    })
  );

  it.effect.prop(
    "round-trips schema-derived document ids",
    [DocumentId],
    Effect.fnUntraced(function* ([id]) {
      const encoded = yield* S.encodeEffect(DocumentId)(id);
      expect(encoded).toBe(id);
      const decoded = yield* S.decodeEffect(DocumentId)(encoded);
      return DocumentId.equivalence(decoded, id);
    }),
    { arbitrary: fcRuns(50) }
  );

  it("preserves explicit metadata overrides", () => {
    expect(CustomDocumentId.tableName).toBe("custom_document");
    expect(CustomDocumentId.resource).toBe("custom.document");
    expect(CustomDocumentId.entityType).toBe("CustomDocument");
    expect(CustomDocumentId.brand).toBe("CustomDocumentId");
    expect(O.getOrThrow(CustomDocumentId.definition.overrides.description)).toBe("Custom document id.");
  });

  it("supports data-first and data-last factories", () => {
    const dataFirst = EntityId.factory("shared", $I)("task");
    const dataLast = EntityId.factory($I)("shared")("task");

    expect(dataFirst.tableName).toBe("shared_task");
    expect(dataLast.tableName).toBe("shared_task");
  });

  it("is the same module at the package root", () => {
    expect(DomainBarrel.EntityId.factory).toBe(EntityId.factory);
    expect(DomainBarrel.EntityId.EntityIdValue).toBe(EntityId.EntityIdValue);
  });
});
