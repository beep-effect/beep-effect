import { WebAnnotation } from "@beep/rdf/Adapters/WebAnnotation";
import { Dataset, makeDataset, makeLiteral, makeNamedNode, makeQuad, Quad } from "@beep/rdf/Rdf";
import { getSemanticSchemaMetadata } from "@beep/rdf/SemanticSchemaMetadata";
import { RDF_TYPE } from "@beep/rdf/Vocab/Rdf";
import * as SemanticWeb from "@beep/semantic-web";
import * as ShaclValidationServiceModule from "@beep/semantic-web/services/shacl-validation";
import {
  ShaclNodeShape,
  ShaclPropertyShape,
  ShaclSeverity,
  ShaclValidationRequest,
  ShaclValidationViolation,
} from "@beep/semantic-web/services/shacl-validation";
import {
  SparqlQueryRequest,
  SparqlQueryService,
  UnsupportedSparqlQueryServiceLive,
} from "@beep/semantic-web/services/sparql-query";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A, R } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const decodeDataset = S.decodeEffect(Dataset);
const decodeSparqlQueryRequest = S.decodeEffect(SparqlQueryRequest);
const decodeWebAnnotation = S.decodeEffect(WebAnnotation);
const decodeDatasetResult = S.decodeResult(Dataset);
const encodeDataset = S.encodeEffect(Dataset);
const encodeShaclNodeShape = S.encodeEffect(ShaclNodeShape);
const encodeShaclPropertyShape = S.encodeEffect(ShaclPropertyShape);
const encodeShaclValidationRequest = S.encodeEffect(ShaclValidationRequest);
const encodeSparqlQueryRequest = S.encodeEffect(SparqlQueryRequest);
const encodeDatasetResult = S.encodeResult(Dataset);
const isShaclSeverity = S.is(ShaclSeverity);

const dataset = makeDataset([
  makeQuad(
    makeNamedNode("https://example.com/people/alice"),
    makeNamedNode("https://schema.org/name"),
    makeLiteral("Alice")
  ),
  makeQuad(makeNamedNode("https://example.com/people/alice"), RDF_TYPE, makeNamedNode("https://schema.org/Person")),
]);

const BoundedDataset = S.Struct({ quads: S.Array(Quad).check(S.isMaxLength(3)) });
const DatasetArbitrary = Arbitrary.schema(BoundedDataset).pipe(Arbitrary.map(({ quads }) => makeDataset(quads)));
const ServiceTestLayer = UnsupportedSparqlQueryServiceLive;

describe("Services and Surface", () => {
  it.effect("publishes a canonical arbitrary for SHACL severity", () =>
    Effect.gen(function* () {
      const sampleEffect1 = yield* Arbitrary.sampleEffect(Arbitrary.schema(ShaclSeverity), { count: 20, seed: 0x5eed });
      pipe(A.every(sampleEffect1, isShaclSeverity), assertTrue);
    })
  );

  it("models validation findings as a severity tagged union", () => {
    const finding = ShaclValidationViolation.cases.warning.make({
      focusNode: "https://example.com/people/alice",
      message: "A name is recommended.",
      path: makeNamedNode("https://schema.org/name"),
    });

    pipe(ShaclValidationViolation.guards.warning(finding), assertTrue);
    pipe(ShaclValidationViolation.guards.violation(finding), assertFalse);
  });

  it("keeps the package root surface curated to the service contracts", () => {
    const surface = pipe(R.keys(SemanticWeb), A.sort(Order.String));
    expect(surface).toEqual(expect.arrayContaining(["ShaclValidationService", "SparqlQueryService"]));
    expect(surface, "model families live in @beep/rdf; the legacy re-exports must not return").not.toEqual(
      expect.arrayContaining(["IRI"])
    );
    expect(surface).not.toEqual(expect.arrayContaining(["Dataset"]));
    expect(surface).not.toEqual(expect.arrayContaining(["ProvBundle"]));
  });

  it("audits semantic schema metadata coverage for the service contract families", () => {
    const auditModules: ReadonlyArray<{
      readonly exclude: ReadonlyArray<string>;
      readonly exports: R.ReadonlyRecord<string, unknown>;
      readonly name: string;
    }> = [
      {
        exclude: ["ShaclSeverity"],
        exports: ShaclValidationServiceModule,
        name: "services/shacl-validation",
      },
    ];

    for (const moduleAudit of auditModules) {
      const schemaEntries = pipe(
        R.toEntries(moduleAudit.exports),
        A.filter(
          (entry): entry is [string, S.Top] =>
            /^[A-Z]/.test(entry[0]) && S.isSchema(entry[1]) && !pipe(moduleAudit.exclude, A.contains(entry[0]))
        )
      );

      expect(schemaEntries.length, moduleAudit.name).toBeGreaterThan(0);

      for (const [name, schema] of schemaEntries) {
        const metadata = getSemanticSchemaMetadata(schema);
        assertTrue(O.isSome(metadata), `${moduleAudit.name}.${name}`);
        deepStrictEqual(
          O.map(metadata, (m) => m.canonicalName),
          O.some(name),
          `${moduleAudit.name}.${name}`
        );
      }
    }
  });

  it.prop(
    "round-trips schema-derived RDF datasets through boundary encoders",
    [DatasetArbitrary],
    ([generatedDataset]) => {
      const encodedDataset = encodeDatasetResult(generatedDataset);
      const reencodedDataset = pipe(
        encodedDataset,
        Result.flatMap(decodeDatasetResult),
        Result.flatMap(encodeDatasetResult)
      );

      pipe(encodedDataset, Result.isSuccess, assertTrue);
      expect(reencodedDataset).toEqual(encodedDataset);

      return true;
    },
    { arbitrary: fcRuns(5) }
  );

  it.effect(
    "keeps optional service control fields absent in encoded wire shapes when omitted",
    Effect.fnUntraced(function* () {
      const emptyDataset = yield* decodeDataset({ quads: [] });
      const namedNode = makeNamedNode("https://schema.org/name");

      const encodedPropertyShape = yield* encodeShaclPropertyShape(
        ShaclPropertyShape.make({
          path: namedNode,
        })
      );
      const encodedNodeShape = yield* encodeShaclNodeShape(
        ShaclNodeShape.make({
          properties: [],
        })
      );
      const encodedValidationRequest = yield* encodeShaclValidationRequest(
        ShaclValidationRequest.make({
          dataset: emptyDataset,
          shapes: [],
        })
      );
      const encodedSparqlRequest = yield* encodeSparqlQueryRequest(
        SparqlQueryRequest.make({
          dataset: emptyDataset,
          profile: "ask",
          query: "ASK { ?s ?p ?o }",
        })
      );

      expect(encodedPropertyShape).not.toHaveProperty("minCount");
      expect(encodedPropertyShape).not.toHaveProperty("maxCount");
      expect(encodedPropertyShape).not.toHaveProperty("datatype");
      expect(encodedPropertyShape).not.toHaveProperty("class");
      expect(encodedPropertyShape).not.toHaveProperty("hasValue");
      expect(encodedNodeShape).not.toHaveProperty("id");
      expect(encodedNodeShape).not.toHaveProperty("targetNode");
      expect(encodedNodeShape).not.toHaveProperty("targetClass");
      expect(encodedValidationRequest).not.toHaveProperty("maxResults");
      expect(encodedValidationRequest).not.toHaveProperty("shapesDataset");
      expect(encodedSparqlRequest).not.toHaveProperty("timeoutMs");
    })
  );

  it.layer(ServiceTestLayer, { timeout: "10 seconds" })("with canonical service layers", (it) => {
    it.effect(
      "exposes the unsupported SPARQL fallback and the web-annotation seam DTOs",
      Effect.fnUntraced(function* () {
        const service = yield* SparqlQueryService;
        const decodedSparqlQueryRequest = yield* decodeSparqlQueryRequest({
          dataset: yield* encodeDataset(dataset),
          profile: "select",
          query: "SELECT * WHERE { ?s ?p ?o }",
        });
        const error = yield* service.execute(decodedSparqlQueryRequest).pipe(Effect.flip);

        expect(error.message).toBe("No SPARQL engine is wired into the v1 semantic-web package.");

        const annotation = yield* decodeWebAnnotation({
          id: "https://example.com/annotations/1",
          target: {
            selector: {
              exact: "Alice",
              type: "TextQuoteSelector",
            },
            source: "https://example.com/documents/1",
          },
          type: "Annotation",
        });

        expect(annotation.type).toBe("Annotation");
        expect(A.map(annotation.target.selector, (selector) => selector.type)).toEqual(["TextQuoteSelector"]);
      })
    );
  });
});
