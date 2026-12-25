import { CurieFromIri, fromVocab, iri } from "@beep/identity/Registry";
import { it } from "@beep/test-runner";
import { describe, expect, expectTypeOf } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import type * as O from "effect/Option";

const widen = (value: O.Option<string>): O.Option<string> => value;
const fixture = fromVocab({
  ex: { iri: "https://example.test/ns#", terms: ["Thing", "knows"] },
  "ex-deep": { iri: "https://example.test/ns#deep/", terms: ["Leaf"] },
});

describe("the registry CURIE codec", () => {
  it("keeps the literal IRI type of a registered CURIE", () => {
    expectTypeOf(iri("skos:prefLabel")).toEqualTypeOf<"http://www.w3.org/2004/02/skos/core#prefLabel">();
    expect(iri("skos:prefLabel")).toBe("http://www.w3.org/2004/02/skos/core#prefLabel");
  });
});

describe("a registry view over a bare vocabulary", () => {
  it("expands and contracts exactly, with no fallback to the generated registry", () => {
    assertSome(widen(fixture.expand("ex:Thing")), "https://example.test/ns#Thing");
    assertSome(fixture.contract("https://example.test/ns#Thing"), "ex:Thing");
    assertSome(fixture.contract("https://example.test/ns#deep/Leaf"), "ex-deep:Leaf");
    assertNone(fixture.contract("https://example.test/ns#deep/"));
    assertNone(fixture.expand("skos:prefLabel"));
    assertTrue(Result.isFailure(S.encodeUnknownResult(CurieFromIri)("https://example.test/ns#Thing")));
  });

  it("holds no bindings and no deprecations", () => {
    assertNone(fixture.bindingOf("@beep/identity/Anything"));
    assertNone(fixture.replacementOf("https://example.test/ns#Thing"));
  });
});
