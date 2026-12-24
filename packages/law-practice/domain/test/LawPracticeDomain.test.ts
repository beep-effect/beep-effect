import {
  ApplicationNumber,
  CitingApplicationIdentity,
  extractPatentFigures,
  extractPatentNumber,
  getKindCodeExplanation,
  getPatentDisplay,
  getStatusFromKindCode,
  KindCode,
  LawPracticeFixtureKey,
  LawPracticeText,
  OfficeCode,
  PatentNumber,
  parsePatentSections,
  WipoSt13OfficeCode,
} from "@beep/law-practice-domain";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const decodeCitingApplicationIdentityOption = S.decodeOption(CitingApplicationIdentity);
const decodeUnknownCitingApplicationIdentityOption = S.decodeUnknownOption(CitingApplicationIdentity);
const isApplicationNumber = S.is(ApplicationNumber);
const isKindCode = S.is(KindCode);
const isLawPracticeFixtureKey = S.is(LawPracticeFixtureKey);
const isLawPracticeText = S.is(LawPracticeText);
const isOfficeCode = S.is(OfficeCode);
const isPatentNumber = S.is(PatentNumber);
const isWipoSt13OfficeCode = S.is(WipoSt13OfficeCode);

const assertSchemaEncodedRoundTrip = Effect.fn("DomainTest.assertSchemaEncodedRoundTrip")(function* <
  Schema extends S.Codec<unknown>,
>(schema: Schema, value: Schema["Type"], label: string) {
  const argument = S.decodeUnknownEffect(schema);
  const value1 = yield* S.encodeEffect(schema)(value);
  const decoded = yield* argument(value1);
  expect(S.toEquivalence(schema)(decoded, value), label).toBe(true);
});
const assertSchemaDecodesToSelf = Effect.fn("DomainTest.assertSchemaDecodesToSelf")(function* <
  Schema extends S.Codec<unknown>,
>(schema: Schema, value: Schema["Type"], label: string) {
  const decoded = yield* S.decodeUnknownEffect(schema)(value);
  expect(S.is(schema)(value) && S.toEquivalence(schema)(decoded, value), label).toBe(true);
});

describe("@beep/law-practice-domain", () => {
  it("handles patent metadata helper defaults and representative values", () => {
    expect(getStatusFromKindCode()).toBe("unknown");
    expect(getStatusFromKindCode({ country: "WO" })).toBe("international");
    expect(getStatusFromKindCode({ country: "US", kindCode: O.some("B2") })).toBe("granted");
    assertNone(getKindCodeExplanation());
    expect(O.getOrThrow(getKindCodeExplanation({ country: "EP", kindCode: "A1" }))).toContain("European");

    const display = getPatentDisplay({
      metadata: { country: "US", kind_code: "B2", patent_number: "7654321" },
    });
    expect(display.formatted).toBe("US 7,654,321 B2");
    expect(getPatentDisplay().status).toBe("unknown");
    expect(extractPatentFigures()).toEqual([]);
    expect(extractPatentFigures({ imageUrls: { figure1: "https://example.com/patents/figure-1.png" } })).toHaveLength(
      1
    );

    const content = "## Abstract\nA compact tool.\n\n## Claims\n1. A tool.";
    const sections = parsePatentSections({ content, requestedSections: ["abstract", "claims"] });
    expect(O.getOrThrow(sections.abstract)).toContain("A compact tool.");
    expect(O.getOrThrow(sections.claims)).toBe("1. A tool.");
    expect(extractPatentNumber({ content: "**Patent Number:** US 7,654,321 B2" })).toBe("US 7654321 B2");
  });

  it("validates law-practice entity field schemas", () => {
    expect(isLawPracticeFixtureKey("claim.1")).toBe(true);
    expect(isLawPracticeFixtureKey("")).toBe(false);
    expect(isLawPracticeText("A widget comprising a hinge.")).toBe(true);
    expect(isLawPracticeText("")).toBe(false);
  });

  it("validates WIPO patent application and publication identifiers", () => {
    expect(isApplicationNumber("102014000345678")).toBe(true);
    expect(isApplicationNumber("112015012345679")).toBe(true);
    expect(isApplicationNumber("912014000345678")).toBe(true);
    expect(isApplicationNumber("102014AB0345678")).toBe(true);
    expect(isApplicationNumber("202016000004321")).toBe(false);
    expect(isApplicationNumber("XX 10 2014 345678")).toBe(false);

    expect(isPatentNumber("1234567890123")).toBe(true);
    expect(isPatentNumber("12345678901234")).toBe(false);
    expect(isPatentNumber("US1234567B2")).toBe(false);

    expect(OfficeCode.is.US("US")).toBe(true);
    expect(OfficeCode.is.EP("EP")).toBe(true);
    expect(OfficeCode.is.XX("XX")).toBe(true);
    expect(isOfficeCode("AA")).toBe(false);
    expect(isWipoSt13OfficeCode("EP")).toBe(true);
    expect(isWipoSt13OfficeCode("US")).toBe(false);
    expect(isWipoSt13OfficeCode("XX")).toBe(false);
    expect(WipoSt13OfficeCode.is.EP("EP")).toBe(true);
    expect("US" in WipoSt13OfficeCode.is).toBe(false);
    expect("XX" in WipoSt13OfficeCode.is).toBe(false);
    pipe(
      decodeCitingApplicationIdentityOption({
        applicationNumber: "102014000345678",
        kind: "WipoSt13",
        officeCode: "EP",
      }),
      O.isSome,
      assertTrue
    );
    assertNone(
      decodeUnknownCitingApplicationIdentityOption({
        applicationNumber: "102018000138242",
        kind: "WipoSt13",
        officeCode: "US",
      })
    );
    assertNone(
      decodeUnknownCitingApplicationIdentityOption({
        applicationNumber: "102014000345678",
        kind: "WipoSt13",
      })
    );

    expect(KindCode.is.A("A")).toBe(true);
    expect(KindCode.is.A1("A1")).toBe(true);
    expect(KindCode.is.B9("B9")).toBe(true);
    expect(isKindCode("A0")).toBe(false);
  });

  it.prop(
    "covers patent identifiers with schema-derived arbitraries",
    [PatentNumber],
    ([patentNumber]) => {
      expect(isPatentNumber(patentNumber)).toBe(true);
    },
    { arbitrary: fcRuns(25) }
  );

  it.effect.prop(
    "round-trips schema-owned law-practice invariants through encoded form",
    {
      LawPracticeFixtureKey: Arbitrary.schema(LawPracticeFixtureKey),
      LawPracticeFixtureKeySelf: Arbitrary.schema(LawPracticeFixtureKey),
      LawPracticeText: Arbitrary.schema(LawPracticeText),
      LawPracticeTextSelf: Arbitrary.schema(LawPracticeText),
    },
    (values) =>
      Effect.gen(function* () {
        yield* assertSchemaEncodedRoundTrip(
          LawPracticeFixtureKey,
          values.LawPracticeFixtureKey,
          "LawPracticeFixtureKey"
        );
        yield* assertSchemaDecodesToSelf(
          LawPracticeFixtureKey,
          values.LawPracticeFixtureKeySelf,
          "LawPracticeFixtureKey decode to self"
        );
        yield* assertSchemaEncodedRoundTrip(LawPracticeText, values.LawPracticeText, "LawPracticeText");
        yield* assertSchemaDecodesToSelf(LawPracticeText, values.LawPracticeTextSelf, "LawPracticeText decode to self");
      }),
    { arbitrary: fcRuns(10) }
  );

  it("keeps the WIPO ST.13 office set equal to every ST.3 office except US and XX", () => {
    // WipoSt13OfficeCode spells its complement out as an explicit pick; this
    // fails when OfficeCode gains a code the pick does not list.
    const expected = HashSet.fromIterable(
      A.filter(OfficeCode.literals, (code) => !OfficeCode.is.US(code) && !OfficeCode.is.XX(code))
    );
    const actual = HashSet.fromIterable(WipoSt13OfficeCode.literals);

    expect(HashSet.size(actual)).toBe(WipoSt13OfficeCode.literals.length);
    assertTrue(Equal.equals(actual, expected));
  });
});
