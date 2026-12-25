import { $SharedDomainId } from "@beep/identity/packages";
import * as EntityId from "@beep/shared-domain/entity/EntityId";
import * as ClaimLifecycle from "@beep/shared-domain/values/ClaimLifecycle";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSuccess, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const decodeUnknownEntityIdOptions = S.decodeUnknownEffect(EntityId.Options);
const encodeEntityIdDefinition = S.encodeEffect(EntityId.Definition);
const encodeEntityIdOptions = S.encodeEffect(EntityId.Options);

const $I = $SharedDomainId.create("test/SchemaParity");
const makeSharedId = EntityId.factory("shared", $I);
const DocumentId = makeSharedId("document");
const CustomDocumentId = makeSharedId("document", {
  brand: "CustomDocumentId",
  description: "Custom document id.",
  entityType: "CustomDocument",
  resource: "custom.document",
  tableName: "custom_document",
});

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

const testCodecRoundTrip = <A, I>(name: string, schema: S.Codec<A, I, never, never>) => {
  const decode = S.decodeUnknownEffect(schema);
  const encode = S.encodeEffect(schema);
  const equivalent = S.toEquivalence(schema);
  it.effect.prop(
    name,
    [schema],
    Effect.fnUntraced(function* ([value]) {
      const encoded = yield* encode(value);
      const decoded = yield* decode(encoded);
      assertTrue(equivalent(decoded, value));
    }),
    { arbitrary: fcRuns(25) }
  );
};

describe("shared-domain schema parity", () => {
  it.effect(
    "keeps EntityId option defaults encoded as optional keys",
    Effect.fnUntraced(function* () {
      const emptyOptions = EntityId.Options.make({});
      const explicitOptions = yield* decodeUnknownEntityIdOptions({
        brand: "CustomDocumentId",
        description: "Custom document id.",
        entityType: "CustomDocument",
        resource: "custom.document",
        tableName: "custom_document",
      });

      assertNone(emptyOptions.brand);
      const encodedEntityIdOptions = yield* encodeEntityIdOptions(emptyOptions);
      expect(encodedEntityIdOptions).toEqual({});
      const encodedEntityIdOptions1 = yield* encodeEntityIdOptions(explicitOptions);
      expect(encodedEntityIdOptions1).toEqual({
        brand: "CustomDocumentId",
        description: "Custom document id.",
        entityType: "CustomDocument",
        resource: "custom.document",
        tableName: "custom_document",
      });
      const encodedEntityIdDefinition = yield* encodeEntityIdDefinition(CustomDocumentId.definition);
      expect(encodedEntityIdDefinition).toEqual({
        brand: "CustomDocumentId",
        description: "Custom document id.",
        entityType: "CustomDocument",
        name: "document",
        overrides: {
          brand: "CustomDocumentId",
          description: "Custom document id.",
          entityType: "CustomDocument",
          resource: "custom.document",
          tableName: "custom_document",
        },
        resource: "custom.document",
        slice: "shared",
        tableName: "custom_document",
      });
    })
  );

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
    testCodecRoundTrip("EntityId.Options codec round trip", EntityId.Options);
    testCodecRoundTrip("EntityId.Definition codec round trip", EntityId.Definition);
  });

  it("keeps entity-id value statics colocated on the schema", () => {
    assertTrue(S.is(EntityId.EntityIdValue)(EntityId.EntityIdValue.make(1)));
    expect(Result.getOrThrow(S.decodeResult(EntityId.EntityIdValue)(1))).toBe(EntityId.EntityIdValue.make(1));
    S.decodeOption(EntityId.EntityIdValue)(1).pipe(O.isSome, assertTrue);
    assertTrue(DocumentId.equivalence(DocumentId.make(1), DocumentId.make(1)));
  });
});
