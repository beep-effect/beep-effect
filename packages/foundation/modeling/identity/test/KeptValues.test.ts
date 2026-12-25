import { fcRuns } from "@beep/fc-runs";
import { IRI } from "@beep/identity/Iri";
import { $I as $BeepId, $EpistemicId } from "@beep/identity/packages";
import { iri, mint, mintEncoded, namespace } from "@beep/identity/Registry";
import { it } from "@beep/test-runner";
import { describe, expect, expectTypeOf } from "@effect/vitest";
import { assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import snapshot from "../registry/term-snapshot.json" with { type: "json" };

const runs = { arbitrary: fcRuns(100) };
const isIri = S.is(IRI);

const Segment = S.String.check(
  S.isNonEmpty(),
  S.makeFilter((segment: string) => !Str.startsWith("/")(segment) && !Str.endsWith("/")(segment))
);

const $SemanticFoundation = $BeepId.create("ontology").create("semantic-foundation");
const graphIdentity = $BeepId.create("practice-kg");

describe("kept internal values preserve stored composer bytes and stable instance namespaces", () => {
  it("declares the claim gate terms and instance base with their stored bytes", () => {
    expect(iri("epistemic:Claim")).toBe($EpistemicId.create("Claim").iri);
    expect(iri("epistemic:hasEvidenceQuote")).toBe($EpistemicId.create("hasEvidenceQuote").iri);
    expect(iri("epistemic:claim")).toBe($EpistemicId.create("claim").iri);
    assertSuccess(
      mintEncoded("epistemic:claim", "fixture key/1"),
      `${$EpistemicId.create("claim").iri}/${encodeURIComponent("fixture key/1")}`
    );
  });

  it("declares the XMP namespace recorded media carry", () => {
    expect(namespace("beepQA").iri).toBe(`${$BeepId.create("qa").create("1.0").iri}/`);
    expectTypeOf(namespace("beepQA").iri).toEqualTypeOf<"https://beep-effect.com/ns/qa/1.0/">();
  });

  it("declares the document annotation terms", () => {
    expect(iri("document:pattern"), "packages/foundation/modeling/rdf/src/Adapters/DocumentAnnotation.ts").toBe(
      $BeepId.create("document/pattern").iri
    );
    expect(iri("document:citation")).toBe($BeepId.create("document/citation").iri);
  });

  it("declares the practice KG graph bases, one per node kind", () => {
    const kinds = ["client", "docket_family", "docket", "application", "patent", "document", "email_archive"] as const;
    for (const kind of kinds) {
      expect(iri(`practice-kg:${kind}`), "packages/law-practice/server/src/PracticeKg.projections.ts: graphIri").toBe(
        graphIdentity.create(kind).iri
      );
    }
  });

  it("declares the published ontology and vocabulary namespaces", () => {
    expect(namespace("semantic-foundation").iri).toBe(`${$SemanticFoundation.iri}/`);
    expect(mint("semantic-foundation", "taxonomy", "legal-intake")).toBe(
      $SemanticFoundation.create("taxonomy/legal-intake").iri
    );
    expect(namespace("semantica").iri).toBe(`${$BeepId.create("semantica").iri}/`);
    expect(namespace("lejeune").iri).toBe(`${$BeepId.create("lejeune").create("ontology").iri}/`);
  });

  it("publishes every kept namespace IRI in the term snapshot", () => {
    const prefixes = [
      "beepQA",
      "contracts",
      "document",
      "documents-taxonomy",
      "epistemic",
      "identity-rdf",
      "lejeune",
      "practice-kg",
      "qa",
      "schemas",
      "semantic-foundation",
      "semantica",
      "skill-contract",
    ] as const;
    for (const prefix of prefixes) {
      expect(snapshot.terms).toContain(namespace(prefix).iri);
      expect(A.some(snapshot.namespaces, (row) => row.prefix === prefix && row.iri === namespace(prefix).iri)).toBe(
        true
      );
    }
  });

  it.prop(
    "mints composer bytes under a kept instance base and refuses bytes invalid in an IRI",
    [Segment, Segment],
    ([kind, key]) => {
      const sameBytes = (minted: () => string, composed: string) =>
        isIri(composed) ? expect(minted()).toBe(composed) : expect(minted).toThrow();
      sameBytes(() => mint("practice-kg:client", key), graphIdentity.create("client").create(key).iri);
      sameBytes(() => mint("semantic-foundation", kind, key), $SemanticFoundation.create(kind).create(key).iri);
    },
    runs
  );
});
