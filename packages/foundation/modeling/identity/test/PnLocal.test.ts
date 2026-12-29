import { isSafeLocal, SafePnLocal, SafePnPrefix } from "@beep/identity";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";

const decodeUnknownSafePnLocalOption = S.decodeUnknownOption(SafePnLocal);
const decodeUnknownSafePnPrefixOption = S.decodeUnknownOption(SafePnPrefix);
const encodeSafePnLocalOption = S.encodeOption(SafePnLocal);
const encodeSafePnPrefixOption = S.encodeOption(SafePnPrefix);

const isSafePrefix = S.is(SafePnPrefix);

describe("PnLocal", () => {
  it("recognizes safe unescaped Turtle PN_LOCAL values", () => {
    expect(isSafeLocal("ClassificationPin")).toBe(true);
    expect(isSafeLocal("Classification.models/ClassificationPin")).toBe(false);
    expect(isSafeLocal("a.b")).toBe(true);
    expect(isSafeLocal("a.b.")).toBe(false);
    expect(isSafeLocal("9lives")).toBe(true);
    expect(isSafeLocal("")).toBe(false);
    expect(isSafeLocal("claim#1")).toBe(false);
  });

  it("recognizes safe unescaped Turtle PN_PREFIX values", () => {
    expect(isSafePrefix("skos")).toBe(true);
    expect(isSafePrefix("schema.org")).toBe(true);
    expect(isSafePrefix("bad:prefix")).toBe(false);
    expect(isSafePrefix("9lives")).toBe(false);
    expect(isSafePrefix("bad.")).toBe(false);
  });

  it.prop(
    "round-trips generated safe PN_LOCAL schema values",
    [Arbitrary.schema(SafePnLocal)],
    ([local]) => {
      const decoded = O.flatMap(encodeSafePnLocalOption(local), decodeUnknownSafePnLocalOption);

      expect(O.exists(decoded, (value) => Equal.equals(value, local))).toBe(true);
      expect(isSafeLocal(local)).toBe(true);

      return true;
    },
    { arbitrary: fcRuns(100) }
  );

  it.prop(
    "round-trips generated safe PN_PREFIX schema values",
    [Arbitrary.schema(SafePnPrefix)],
    ([prefix]) => {
      const decoded = O.flatMap(encodeSafePnPrefixOption(prefix), decodeUnknownSafePnPrefixOption);

      expect(O.exists(decoded, (value) => Equal.equals(value, prefix))).toBe(true);
      expect(isSafePrefix(prefix)).toBe(true);

      return true;
    },
    { arbitrary: fcRuns(100) }
  );
});

describe("PN_LOCAL boundary grammar", () => {
  it("checks single characters, interior punctuation, and invalid final units", () => {
    for (const value of ["a", ":", "a:b", "a\u0300b", "a\u203Fb"]) expect(isSafeLocal(value), value).toBe(true);
    for (const value of ["!a", "a/b", "a ", "a.!"]) expect(isSafeLocal(value), value).toBe(false);
    for (const value of ["a", "a.b", "a-b"]) expect(isSafePrefix(value), value).toBe(true);
    for (const value of ["", "a:b", "a/b", "a:"]) expect(isSafePrefix(value), value).toBe(false);
  });
});

it.effect(
  "preserves PN names through both arbitrary-codec directions",
  Effect.fnUntraced(function* () {
    for (const schema of [SafePnLocal, SafePnPrefix]) {
      const arbitrary = S.resolveAnnotations(schema)?.toCodecArbitrary;
      if (typeof arbitrary !== "function") return expect.fail("Expected a PN name arbitrary codec");
      const link = (arbitrary as S.Annotations.ToArbitrary.Declaration<string, []>)({
        typeParameters: [],
        constraint: undefined,
      });
      if (link.transformation._tag !== "Transformation")
        return expect.fail("Expected a bidirectional PN name transformation");
      const codec = S.make<S.Codec<string, string>>(SchemaAST.decodeTo(link.to, schema.ast, link.transformation));
      const value = schema === SafePnPrefix ? "skos" : "prefLabel";
      const value1 = yield* S.decodeEffect(codec)(value);
      expect(value1).toBe(value);
      const value2 = yield* S.encodeEffect(codec)(value);
      expect(value2).toBe(value);
    }
  })
);

it.effect.each([SafePnLocal, SafePnPrefix])(
  "generates varied grammar-valid PN names %#",
  Effect.fnUntraced(function* (schema) {
    const values = yield* Arbitrary.sampleEffect(Arbitrary.schema(schema), {
      count: 128,
      size: 40,
      seed: 20260708,
    });

    expect(values).toHaveLength(128);
    expect(A.dedupe(values).length).toBeGreaterThan(5);
    expect(A.every(values, S.is(schema))).toBe(true);
    expect(A.some(values, (value) => /[\u{10000}-\u{EFFFF}]/u.test(value))).toBe(true);
  })
);
