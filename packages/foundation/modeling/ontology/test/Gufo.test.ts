import { TermIri } from "@beep/identity/Term";
import {
  GufoClassType,
  GufoTyping,
  GufoTypings,
  MediationCardinality,
  supertypes,
  TypedHierarchy,
} from "@beep/ontology/Gufo";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const term = (local: string) => TermIri.make(`https://example.test/onto/${local}`);

const typing = (classType: GufoClassType) =>
  GufoTyping.make({ classType, instanceCategory: "Object", mediates: HashMap.empty() });

const hierarchy = (edges: ReadonlyArray<readonly [string, ReadonlyArray<string>]>) =>
  TypedHierarchy.make({
    typing: HashMap.empty(),
    specializes: HashMap.fromIterable(
      A.map(edges, ([local, direct]) => [term(local), HashSet.fromIterable(A.map(direct, term))])
    ),
  });

describe("gUFO typing", () => {
  it("lists the transitive supertypes of a term in IRI order and an unknown term alone", () => {
    const people = hierarchy([
      ["Student", ["Person"]],
      ["Person", ["Agent"]],
    ]);
    expect(supertypes(people)(term("Student"))).toEqual([term("Agent"), term("Person"), term("Student")]);
    expect(supertypes(people)(term("Marriage"))).toEqual([term("Marriage")]);
  });

  it.effect("encodes typings and hierarchies in IRI order and refuses mediation outside relators", () =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(GufoTypings)(
        HashMap.make([term("b"), typing("Category")], [term("a"), typing("Kind")])
      );
      expect(A.map(encoded, ([iri]) => iri)).toEqual([term("a"), term("b")]);
      const encodedHierarchy = yield* S.encodeEffect(TypedHierarchy)(hierarchy([["c", ["b", "a"]]]));
      expect(encodedHierarchy.specializes).toEqual([[term("c"), [term("a"), term("b")]]]);
      const decode = S.decodeUnknownOption(GufoTyping);
      assertNone(decode({ classType: "Kind", instanceCategory: "Relator", mediates: [] }));
      assertNone(decode({ classType: "Kind", instanceCategory: "Object", mediates: [[term("a"), 1]] }));
      assertNone(decode({ classType: "Kind", instanceCategory: "Relator", mediates: [[term("a"), 0]] }));
      assertSome(
        O.map(decode({ classType: "Kind", instanceCategory: "Relator", mediates: [[term("a"), 2]] }), (value) =>
          HashMap.get(value.mediates, term("a"))
        ),
        O.some(2)
      );
    })
  );

  it.effect.prop(
    "round-trips a relator typing of every class type and cardinality",
    [GufoClassType, MediationCardinality],
    Effect.fnUntraced(function* ([classType, cardinality]) {
      const mediates = HashMap.make([term("a"), cardinality]);
      const relator = GufoTyping.make({ classType, instanceCategory: "Relator", mediates });
      const encoded = yield* S.encodeEffect(GufoTyping)(relator);
      expect(encoded).toEqual({ classType, instanceCategory: "Relator", mediates: [[term("a"), cardinality]] });
      const decoded = yield* S.decodeEffect(GufoTyping)(encoded);
      return S.toEquivalence(GufoTyping)(decoded, relator);
    }),
    { arbitrary: fcRuns(50) }
  );
});
