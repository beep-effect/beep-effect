import { IRI } from "@beep/identity/Iri";
import {
  applyChangeOperationsWithDelta,
  ChangeOperation,
  CreateSessionInput,
  createSession,
  OntologyChangeActor,
  Session,
  SessionId,
} from "@beep/ontology-domain/aggregates/Session";
import {
  ExportOntologyProvenanceCommand,
  ExportOntologyProvenanceResult,
  OntologyFilePath,
  OntologyFileStore,
  OntologyReasonerLive,
  OntologySparqlRunner,
  OntologyValidationRunner,
  OntologyValidationRunnerLive,
  ParseTurtleResult,
  ReadOntologyFileRequest,
  ReadOntologyFileResult,
  RunOntologyValidationInput,
  readCommittedOntologyEvidence,
  SerializeTurtleResult,
  SessionUseCasesLayer,
  TurtleCodec,
} from "@beep/ontology-use-cases/aggregates/Session";
import {
  OntologyFingerprint,
  OntologyToolService,
  OntologyToolServiceLive,
  ProposeChangeBatchRequest,
} from "@beep/ontology-use-cases/tools";
import {
  Literal,
  makeBlankNode,
  makeDataset,
  makeLiteral,
  makeNamedNode,
  makeQuad,
  PrefixMap,
  serializeQuad,
} from "@beep/rdf/Rdf";
import { OWL_CLASS } from "@beep/rdf/Vocab/Owl";
import { RDF_TYPE } from "@beep/rdf/Vocab/Rdf";
import {
  SH_CLASS,
  SH_CLASS_COMPONENT,
  SH_DATATYPE,
  SH_DATATYPE_COMPONENT,
  SH_HAS_VALUE,
  SH_HAS_VALUE_COMPONENT,
  SH_MIN_COUNT,
  SH_MIN_COUNT_COMPONENT,
  SH_NODE_SHAPE,
  SH_PATH,
  SH_PROPERTY,
  SH_TARGET_NODE,
} from "@beep/rdf/Vocab/Shacl";
import { XSD_INTEGER } from "@beep/rdf/Vocab/Xsd";
import { Sha256Hex } from "@beep/schema";
import { CanonicalizationService, DatasetFingerprint } from "@beep/semantic-web/services/canonicalization";
import {
  ShaclValidationResult,
  ShaclValidationService,
  ShaclValidationViolation,
} from "@beep/semantic-web/services/shacl-validation";
import { ShaclValidationServiceLive } from "@beep/shacl";
import { it } from "@beep/test-runner";
import { A, O } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertFalse, assertSome, assertTrue } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { Quad } from "@beep/rdf/Rdf";

const quadLines = (quads: Iterable<Quad>): ReadonlyArray<string> =>
  A.sort(A.map(A.fromIterable(quads), serializeQuad), Order.String);

const decodePrefixMap = S.decodeEffect(PrefixMap);

const sessionId = SessionId.make("session-validation");
const material = makeNamedNode("https://example.test/materials#Material");
const marker = makeNamedNode("https://example.test/marker");
const markerValue = makeNamedNode("https://example.test/marker-value");
const shape = makeNamedNode("urn:shape:material-class");
const property = makeBlankNode("shape-material-class-property");
const testActor = OntologyChangeActor.make("urn:beep:test:validation-actor");

const shapeOperations = (): ReadonlyArray<ChangeOperation> =>
  A.map(
    [
      makeQuad(shape, RDF_TYPE, SH_NODE_SHAPE),
      makeQuad(shape, SH_TARGET_NODE, material),
      makeQuad(shape, SH_PROPERTY, property),
      makeQuad(property, SH_PATH, RDF_TYPE),
      makeQuad(property, SH_HAS_VALUE, OWL_CLASS),
      makeQuad(property, SH_MIN_COUNT, Literal.typed("1", XSD_INTEGER.value)),
    ],
    (quad) =>
      ChangeOperation.make({
        kind: "addQuad",
        partition: "shapes",
        quad,
        actor: testActor,
      })
  );

const testSession = (): Session =>
  applyChangeOperationsWithDelta(
    createSession(
      CreateSessionInput.make({
        id: sessionId,
        baseDataset: makeDataset([makeQuad(material, marker, markerValue)]),
      })
    ),
    shapeOperations()
  ).session;

describe("Ontology validation and provenance", () => {
  const writes = new Map<string, string>();
  const turtle = TurtleCodec.of({
    parse: Effect.fn("TurtleCodec.parse")(function* () {
      return ParseTurtleResult.make({
        dataset: makeDataset([]),
        prefixes: yield* Effect.orDie(decodePrefixMap({})),
      });
    }),
    serialize: Effect.fn("TurtleCodec.serialize")((request) =>
      Effect.succeed(SerializeTurtleResult.make({ source: A.join(quadLines(request.dataset.quads), "\n") }))
    ),
  });
  const fileStore = OntologyFileStore.of({
    read: Effect.fn("OntologyFileStore.read")((request) =>
      Effect.succeed(ReadOntologyFileResult.make({ path: request.path, source: writes.get(request.path) ?? "" }))
    ),
    write: Effect.fn("OntologyFileStore.write")((request) =>
      Effect.sync(() => {
        writes.set(request.path, request.source);
      })
    ),
  });
  const fingerprint = Sha256Hex.make(Str.repeat(64)("0"));
  const tools = OntologyToolServiceLive.pipe(
    Layer.provide(
      Layer.mergeAll(
        SessionUseCasesLayer,
        OntologyValidationRunnerLive,
        OntologyReasonerLive,
        Layer.mock(OntologySparqlRunner, {}),
        Layer.mock(CanonicalizationService, {
          fingerprint: () => Effect.succeed(DatasetFingerprint.make({ canonicalText: "", fingerprint })),
        })
      )
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(TurtleCodec, turtle),
        Layer.succeed(OntologyFileStore, fileStore),
        ShaclValidationServiceLive,
        ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: "." })),
        Path.layer,
        FileSystem.layerNoop({ realPath: () => Effect.succeed("/workspace") })
      )
    )
  );
  it.layer(tools, { timeout: "30 seconds" })((it) => {
    it.effect(
      "only a trusted decision supplied to a saved batch enters the provenance journal",
      Effect.fnUntraced(function* () {
        const service = yield* OntologyToolService;
        const trusted = IRI.make("urn:beep:test:trusted");
        const claimed = IRI.make("urn:beep:test:claimed");
        for (const authorizedBy of [trusted, undefined]) {
          const path = OntologyFilePath.make(authorizedBy === undefined ? "legacy.ttl" : "approved.ttl");
          const response = yield* service.proposeChangeBatch(
            ProposeChangeBatchRequest.make({
              path,
              expectedFingerprint: OntologyFingerprint.make(fingerprint),
              operations: [
                ChangeOperation.make({
                  kind: "addQuad",
                  partition: "asserted",
                  quad: makeQuad(material, marker, markerValue),
                  authorizedBy: claimed,
                }),
              ],
            }),
            testActor,
            authorizedBy
          );
          expect(response.appliedOperations[0]?.authorizedBy).toBe(authorizedBy);
          const history = yield* readCommittedOntologyEvidence(ReadOntologyFileRequest.make({ path }));
          expect(history).toHaveLength(1);
          const journal = writes.get(O.getOrThrow(A.head(history)).provPath);
          expect(journal).toBeDefined();
          expect(journal).not.toContain(claimed);
          if (authorizedBy === undefined) expect(journal).not.toContain("wasInfluencedBy");
          else expect(journal).toContain(`<http://www.w3.org/ns/prov#wasInfluencedBy> <${trusted}>`);
        }
      })
    );
  });
  const ValidationTestLayer = OntologyValidationRunnerLive.pipe(
    Layer.provide(
      Layer.mergeAll(
        ShaclValidationServiceLive,
        Layer.succeed(TurtleCodec, turtle),
        Layer.succeed(OntologyFileStore, fileStore)
      )
    )
  );
  {
    const requiredA = makeNamedNode("https://example.test/required-a");
    const requiredB = makeNamedNode("https://example.test/required-b");
    const shapeA = makeNamedNode("urn:shape:marker-a");
    const shapeB = makeNamedNode("urn:shape:marker-b");
    const propertyA = makeBlankNode("marker-a-property");
    const propertyB = makeBlankNode("marker-b-property");
    const repairQuad = makeQuad(material, marker, requiredB);
    const session = applyChangeOperationsWithDelta(
      createSession(
        CreateSessionInput.make({
          id: sessionId,
          baseDataset: makeDataset([makeQuad(material, marker, markerValue)]),
        })
      ),
      A.map(
        [
          makeQuad(shapeA, RDF_TYPE, SH_NODE_SHAPE),
          makeQuad(shapeA, SH_PROPERTY, propertyA),
          makeQuad(propertyA, SH_PATH, marker),
          makeQuad(propertyA, SH_HAS_VALUE, requiredA),
          makeQuad(shapeB, RDF_TYPE, SH_NODE_SHAPE),
          makeQuad(shapeB, SH_PROPERTY, propertyB),
          makeQuad(propertyB, SH_PATH, marker),
          makeQuad(propertyB, SH_HAS_VALUE, requiredB),
        ],
        (quad) =>
          ChangeOperation.make({
            kind: "addQuad",
            partition: "shapes",
            quad,
          })
      )
    ).session;
    const shacl = ShaclValidationService.of({
      validate: Effect.fn("ShaclValidationService.validate")((request) => {
        const repaired = quadLines(request.dataset.quads).includes(serializeQuad(repairQuad));
        return Effect.succeed(
          ShaclValidationResult.make({
            conforms: repaired,
            truncated: false,
            violations: repaired
              ? []
              : [
                  ShaclValidationViolation.make({
                    focusNode: material.value,
                    path: marker,
                    message: "Expected marker B.",
                    severity: "violation",
                    sourceShape: O.some(shapeB),
                    sourceConstraintComponent: O.some(SH_HAS_VALUE_COMPONENT),
                  }),
                ],
          })
        );
      }),
    });
    const validationLayer = OntologyValidationRunnerLive.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ShaclValidationService, shacl),
          Layer.succeed(TurtleCodec, turtle),
          Layer.succeed(OntologyFileStore, fileStore)
        )
      )
    );
    it.layer(validationLayer, { timeout: "30 seconds" })((it) => {
      it.effect(
        "matches hasValue repairs to the violation source shape when targetNode is absent",
        Effect.fnUntraced(function* () {
          const runner = yield* OntologyValidationRunner;
          const result = yield* runner.run(RunOntologyValidationInput.make({ session }));

          expect(result.repairs).toHaveLength(1);
          assertSome(
            pipe(
              A.head(result.repairs),
              O.map((repair) => A.map(repair.operations, (operation) => serializeQuad(operation.quad)))
            ),
            [serializeQuad(repairQuad)]
          );
        })
      );
    });
    const markerViolation = (sourceShape: typeof shapeA) =>
      ShaclValidationViolation.make({
        focusNode: material.value,
        path: marker,
        message: "Expected a marker.",
        severity: "violation",
        sourceShape: O.some(sourceShape),
        sourceConstraintComponent: O.some(SH_HAS_VALUE_COMPONENT),
      });
    const shiftingShacl = ShaclValidationService.of({
      validate: Effect.fn("ShaclValidationService.validateShifting")((request) => {
        const repaired = quadLines(request.dataset.quads).includes(serializeQuad(repairQuad));
        return Effect.succeed(
          ShaclValidationResult.make({
            conforms: false,
            truncated: false,
            violations: [markerViolation(repaired ? shapeA : shapeB)],
          })
        );
      }),
    });
    const shiftingLayer = OntologyValidationRunnerLive.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ShaclValidationService, shiftingShacl),
          Layer.succeed(TurtleCodec, turtle),
          Layer.succeed(OntologyFileStore, fileStore)
        )
      )
    );
    it.layer(shiftingLayer, { timeout: "30 seconds" })((it) => {
      it.effect(
        "verifies a repair that clears its own violation while another shape still fails",
        Effect.fnUntraced(function* () {
          const runner = yield* OntologyValidationRunner;
          const result = yield* runner.run(RunOntologyValidationInput.make({ session }));

          assertSome(
            pipe(
              A.head(result.repairs),
              O.map((repair) => repair.verified)
            ),
            true
          );
        })
      );
    });
  }
  it.layer(ValidationTestLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "exports decision association and refuses unattributed operations",
      Effect.fnUntraced(function* () {
        const runner = yield* OntologyValidationRunner;
        const base = testSession();
        const authorizedBy = IRI.make("urn:beep:test:allowed-decision");
        const attributed = Session.make({
          ...base,
          changeLog: A.map(base.changeLog, (change) => ChangeOperation.make({ ...change, authorizedBy })),
        });
        const exported = yield* runner.exportProvenance(
          ExportOntologyProvenanceCommand.make({
            session: attributed,
            provPath: OntologyFilePath.make("linked.prov.ttl"),
            datasetPath: OntologyFilePath.make("linked.dataset.ttl"),
          })
        );
        expect(exported.provSource).toContain("wasInfluencedBy");
        expect(exported.provSource).toContain(authorizedBy);
        expect(exported.provSource).toContain(testActor);
        const missingActor = Session.make({
          ...base,
          changeLog: A.map(base.changeLog, ({ kind, partition, quad }) =>
            ChangeOperation.make({ kind, partition, quad })
          ),
        });
        const refused = yield* runner
          .exportProvenance(
            ExportOntologyProvenanceCommand.make({
              session: missingActor,
              provPath: OntologyFilePath.make("refused.prov.ttl"),
              datasetPath: OntologyFilePath.make("refused.dataset.ttl"),
            })
          )
          .pipe(Effect.flip);
        expect(refused._tag).toBe("OntologyValidationError");
        expect(writes.has("refused.prov.ttl")).toBe(false);
      })
    );
  });
  it.layer(ValidationTestLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "offers verified minCount, datatype, and class repairs from the real SHACL engine",
      Effect.fnUntraced(function* () {
        const requiredPath = makeNamedNode("https://example.test/required");
        const agePath = makeNamedNode("https://example.test/age");
        const relatedPath = makeNamedNode("https://example.test/related");
        const relatedValue = makeNamedNode("https://example.test/related-value");
        const runScenario = Effect.fn("OntologyValidationTest.runRepairScenario")(function* (
          data: ReadonlyArray<Quad>,
          propertyQuads: ReadonlyArray<Quad>,
          component: ReturnType<typeof makeNamedNode>
        ) {
          const propertyNode = makeBlankNode(`property-${component.value}`);
          const scenarioShape = makeNamedNode(`urn:shape:${component.value}`);
          const session = applyChangeOperationsWithDelta(
            createSession(
              CreateSessionInput.make({
                id: sessionId,
                baseDataset: makeDataset(data),
              })
            ),
            pipe(
              [
                makeQuad(scenarioShape, RDF_TYPE, SH_NODE_SHAPE),
                makeQuad(scenarioShape, SH_TARGET_NODE, material),
                makeQuad(scenarioShape, SH_PROPERTY, propertyNode),
                ...pipe(
                  propertyQuads,
                  A.map((quad) => makeQuad(propertyNode, quad.predicate, quad.object))
                ),
              ],
              A.map((quad) =>
                ChangeOperation.make({
                  kind: "addQuad",
                  partition: "shapes",
                  quad,
                })
              )
            )
          ).session;
          const runner = yield* OntologyValidationRunner;
          const result = yield* runner.run(RunOntologyValidationInput.make({ session }));
          const repair = yield* pipe(
            result.repairs,
            A.findFirst((proposal) =>
              pipe(
                A.get(result.validation.violations, proposal.violationIndex),
                O.flatMap((violation) => violation.sourceConstraintComponent),
                O.exists((candidate) => candidate.value === component.value)
              )
            ),
            O.match({
              onNone: () => Effect.die(`Missing repair for ${component.value}.`),
              onSome: Effect.succeed,
            })
          );
          const repaired = applyChangeOperationsWithDelta(session, repair.operations).session;
          const verified = yield* runner.run(RunOntologyValidationInput.make({ session: repaired }));

          pipe(repair.verified, assertTrue);
          pipe(verified.validation.conforms, assertTrue);
          return repair;
        });
        const minCountRepair = yield* runScenario(
          [makeQuad(material, marker, markerValue)],
          [
            makeQuad(material, SH_PATH, requiredPath),
            makeQuad(material, SH_MIN_COUNT, Literal.typed("1", XSD_INTEGER.value)),
            makeQuad(material, SH_HAS_VALUE, markerValue),
          ],
          SH_MIN_COUNT_COMPONENT
        );
        const datatypeRepair = yield* runScenario(
          [makeQuad(material, agePath, makeLiteral("7"))],
          [makeQuad(material, SH_PATH, agePath), makeQuad(material, SH_DATATYPE, XSD_INTEGER)],
          SH_DATATYPE_COMPONENT
        );
        const classRepair = yield* runScenario(
          [makeQuad(material, relatedPath, relatedValue)],
          [makeQuad(material, SH_PATH, relatedPath), makeQuad(material, SH_CLASS, OWL_CLASS)],
          SH_CLASS_COMPONENT
        );
        expect(minCountRepair.operations).toHaveLength(1);
        expect(
          pipe(
            datatypeRepair.operations,
            A.map((operation) => operation.kind)
          )
        ).toEqual(["removeQuad", "addQuad"]);
        expect(classRepair.operations).toHaveLength(1);
      }),
      { timeout: 120_000 }
    );
  });

  {
    const blankFocus = makeBlankNode("datatype-focus");
    const agePath = makeNamedNode("https://example.test/age");
    const scenarioShape = makeNamedNode("urn:shape:blank-node-datatype");
    const propertyNode = makeBlankNode("blank-node-datatype-property");
    const value = makeLiteral("7");
    const session = applyChangeOperationsWithDelta(
      createSession(
        CreateSessionInput.make({
          id: sessionId,
          baseDataset: makeDataset([makeQuad(blankFocus, agePath, value)]),
        })
      ),
      A.map(
        [
          makeQuad(scenarioShape, RDF_TYPE, SH_NODE_SHAPE),
          makeQuad(scenarioShape, SH_PROPERTY, propertyNode),
          makeQuad(propertyNode, SH_PATH, agePath),
          makeQuad(propertyNode, SH_DATATYPE, XSD_INTEGER),
        ],
        (quad) => ChangeOperation.make({ kind: "addQuad", partition: "shapes", quad })
      )
    ).session;
    const shacl = ShaclValidationService.of({
      validate: Effect.fn("ShaclValidationService.validate")(() =>
        Effect.succeed(
          ShaclValidationResult.make({
            conforms: false,
            truncated: false,
            violations: [
              ShaclValidationViolation.make({
                focusNode: blankFocus.value,
                path: agePath,
                message: "Expected an integer literal.",
                severity: "violation",
                sourceShape: O.some(scenarioShape),
                sourceConstraintComponent: O.some(SH_DATATYPE_COMPONENT),
                value: O.some(value),
              }),
            ],
          })
        )
      ),
    });
    const validationLayer = OntologyValidationRunnerLive.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ShaclValidationService, shacl),
          Layer.succeed(TurtleCodec, turtle),
          Layer.succeed(OntologyFileStore, fileStore)
        )
      )
    );
    it.layer(validationLayer, { timeout: "30 seconds" })((it) => {
      it.effect(
        "skips datatype repair for a blank-node focus without crashing validation",
        Effect.fnUntraced(function* () {
          const runner = yield* OntologyValidationRunner;
          const result = yield* runner.run(RunOntologyValidationInput.make({ session }));

          expect(result.validation.violations).toHaveLength(1);
          expect(result.repairs).toHaveLength(0);
        })
      );
    });
  }
  it.layer(ValidationTestLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "verifies SHACL repairs, accepts undo, and exports provenance artifacts",
      Effect.fnUntraced(function* () {
        writes.clear();
        const runner = yield* OntologyValidationRunner;
        const initial = testSession();
        const violationResult = yield* runner.run(RunOntologyValidationInput.make({ session: initial }));
        pipe(violationResult.validation.conforms, assertFalse);
        expect(violationResult.validation.violations.length).toBeGreaterThan(0);
        expect(violationResult.repairs.length).toBeGreaterThan(0);
        const repair = violationResult.repairs[0];
        pipe(repair?.verified, assertTrue);
        const repaired = applyChangeOperationsWithDelta(
          initial,
          A.map(repair?.operations ?? [], (operation) => ChangeOperation.make({ ...operation, actor: testActor }))
        ).session;
        const repairedResult = yield* runner.run(RunOntologyValidationInput.make({ session: repaired }));
        pipe(repairedResult.validation.conforms, assertTrue);
        expect(repairedResult.validation.violations).toHaveLength(0);
        const undone = Session.make({
          ...repaired,
          changeLog: pipe(repaired.changeLog, A.dropRight(repair?.operations.length ?? 0)),
        });
        const undoResult = yield* runner.run(RunOntologyValidationInput.make({ session: undone }));
        pipe(undoResult.validation.conforms, assertFalse);
        expect(undoResult.validation.violations.length).toBeGreaterThan(0);
        const exported = yield* runner.exportProvenance(
          ExportOntologyProvenanceCommand.make({
            session: repaired,
            provPath: OntologyFilePath.make("tmp/session-validation.prov.ttl"),
            datasetPath: OntologyFilePath.make("tmp/session-validation.dataset.ttl"),
          })
        );
        expect(S.is(ExportOntologyProvenanceResult)(exported)).toBe(true);
        expect(writes.get(exported.provPath)).toContain("http://www.w3.org/ns/prov#Activity");
        expect(writes.get(exported.datasetPath)).toContain("http://rdfs.org/ns/void#triples");
      }),
      { timeout: 120_000 }
    );
  });
});
