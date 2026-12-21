import { IRI } from "@beep/identity/Iri";
import { $OntologyUseCasesId } from "@beep/identity/packages";
import { ChangeOperation, OntologyChangeActor, SessionId } from "@beep/ontology-domain/aggregates/Session";
import {
  OntologyFilePath,
  OntologyFileStore,
  OntologyFileStoreError,
  OntologyMutationEvidence,
  OntologyReasonerLive,
  OntologySparqlRunner,
  OntologyValidationRunnerLive,
  OpenOntologyFileCommand,
  ParseTurtleResult,
  ReadOntologyFileRequest,
  ReadOntologyFileResult,
  readCommittedOntologyEvidence,
  SaveOntologyFileCommand,
  SerializeTurtleResult,
  SessionUseCases,
  SessionUseCasesLayer,
  TurtleCodec,
} from "@beep/ontology-use-cases/aggregates/Session";
import {
  OntologyToolService,
  OntologyToolServiceLive,
  OpenInspectRequest,
  ProposeChangeBatchRequest,
} from "@beep/ontology-use-cases/tools";
import { Dataset, makeDataset, makeLiteral, makeNamedNode, makeQuad, serializeQuad } from "@beep/rdf/Rdf";
import { Sha256Hex } from "@beep/schema";
import { CanonicalizationService, DatasetFingerprint } from "@beep/semantic-web/services/canonicalization";
import { ShaclValidationServiceLive } from "@beep/shacl";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { WriteOntologyFileRequest } from "@beep/ontology-use-cases/aggregates/Session";

const $I = $OntologyUseCasesId.create("test/OntologyToolService");
const filePath = OntologyFilePath.make("ontology.ttl");
const actor = OntologyChangeActor.make("urn:beep:test:actor");
const decision = IRI.make("urn:beep:test:allowed-decision");
const mutationEvidenceJson = S.fromJsonString(OntologyMutationEvidence);
const decodeMutationEvidence = S.decodeEffect(mutationEvidenceJson);
const encodeMutationEvidence = S.encodeEffect(mutationEvidenceJson);
const jsonDataset = S.fromJsonString(Dataset);
class State extends Context.Service<
  State,
  {
    readonly files: Map<string, string>;
    readonly writes: Ref.Ref<ReadonlyArray<WriteOntologyFileRequest>>;
  }
>()($I`State`) {}
const unexpected = Effect.fn("ToolServiceTest.unexpected")(() => Effect.die("unused unit-test port"));
const fixture = Layer.unwrap(
  Effect.gen(function* () {
    const files = new Map<string, string>();
    const initialSource = yield* S.encodeEffect(jsonDataset)(makeDataset([]));
    files.set(filePath, initialSource);
    const writes = yield* Ref.make<ReadonlyArray<WriteOntologyFileRequest>>([]);
    const store = Layer.succeed(
      OntologyFileStore,
      OntologyFileStore.of({
        read: Effect.fn("ToolServiceTest.read")(function* (request) {
          const source = files.get(request.path);
          return source === undefined
            ? yield* OntologyFileStoreError.make({ reason: "notFound", path: request.path, message: "not found" })
            : ReadOntologyFileResult.make({ path: request.path, source });
        }),
        write: Effect.fn("ToolServiceTest.write")(function* (request) {
          if (
            (request.createOnly === true && files.has(request.path)) ||
            (request.expectedSource !== undefined && files.get(request.path) !== request.expectedSource)
          ) {
            return yield* OntologyFileStoreError.make({
              reason: "writeFailed",
              path: request.path,
              message: "write precondition failed",
            });
          }
          files.set(request.path, request.source);
          yield* Ref.update(writes, A.append(request));
        }),
      })
    );
    const codec = Layer.succeed(
      TurtleCodec,
      TurtleCodec.of({
        parse: Effect.fn("ToolServiceTest.parse")(function* (request) {
          const source = A.join(
            A.filter(Str.split("\n")(request.source), (line) => !Str.startsWith("#")(line)),
            "\n"
          );
          return ParseTurtleResult.make({
            dataset: yield* S.decodeEffect(jsonDataset)(source).pipe(Effect.orDie),
            prefixes: {},
          });
        }),
        serialize: Effect.fn("ToolServiceTest.serialize")(function* (request) {
          return SerializeTurtleResult.make({
            source: yield* S.encodeEffect(jsonDataset)(request.dataset).pipe(Effect.orDie),
          });
        }),
      })
    );
    const digest = yield* Digest.Digest;
    const canonical = Layer.succeed(
      CanonicalizationService,
      CanonicalizationService.of({
        canonicalize: unexpected,
        fingerprint: Effect.fn("ToolServiceTest.fingerprint")(function* (request) {
          const canonicalText = A.join(
            A.sort(A.map(A.fromIterable(request.dataset.quads), serializeQuad), Order.String),
            "\n"
          );
          const fingerprint = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(canonicalText));
          return DatasetFingerprint.make({ canonicalText, fingerprint: Sha256Hex.make(fingerprint) });
        }),
      })
    );
    const ports = Layer.merge(store, codec);
    return OntologyToolServiceLive.pipe(
      Layer.provideMerge(SessionUseCasesLayer.pipe(Layer.provide(ports))),
      Layer.provide(
        OntologyValidationRunnerLive.pipe(Layer.provide(Layer.mergeAll(ports, ShaclValidationServiceLive)))
      ),
      Layer.provide(OntologyReasonerLive),
      Layer.provide(Layer.succeed(OntologySparqlRunner, { run: unexpected })),
      Layer.provide(canonical),
      Layer.provideMerge(ports),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: "/workspace" }))),
      Layer.provide(
        FileSystem.layerNoop({ realPath: Effect.fn("ToolServiceTest.realPath")((path) => Effect.succeed(path)) })
      ),
      Layer.provide(NodePath.layer),
      Layer.provideMerge(Layer.succeed(State, { files, writes }))
    );
  })
).pipe(Layer.provide(Digest.layerWebCrypto));

describe("ontology tool service evidence orchestration", () => {
  it.effect.prop(
    "round-trips schema-derived graph evidence pointers",
    [Arbitrary.schema(OntologyMutationEvidence)],
    ([pointer]) =>
      Effect.gen(function* () {
        const encoded = yield* encodeMutationEvidence(pointer);
        const decoded = yield* decodeMutationEvidence(encoded);
        expect(S.toEquivalence(OntologyMutationEvidence)(decoded, pointer)).toBe(true);
      }),
    { arbitrary: fcRuns(10) }
  );
  it.layer(fixture, { timeout: "30 seconds" })((it) => {
    it.effect(
      "prepares immutable evidence before a conditional save and preserves legacy calls",
      Effect.fnUntraced(function* () {
        const tools = yield* OntologyToolService;
        const state = yield* State;
        const opened = yield* tools.openInspect(OpenInspectRequest.make({ path: filePath }));
        const original = state.files.get(filePath);
        const request = ProposeChangeBatchRequest.make({
          path: filePath,
          expectedFingerprint: opened.fingerprint,
          operations: [
            ChangeOperation.make({
              kind: "addQuad",
              partition: "asserted",
              quad: makeQuad(makeNamedNode("urn:test:s"), makeNamedNode("urn:test:p"), makeLiteral("value")),
            }),
          ],
        });
        const changed = yield* tools.proposeChangeBatch(request, actor, decision);
        expect(changed.currentFingerprint).not.toBe(opened.fingerprint);
        const writes = yield* Ref.get(state.writes);
        expect(writes).toHaveLength(4);
        const previous = O.getOrThrow(A.get(writes, 0));
        expect(previous.source).toBe(original);
        expect(previous.createOnly).toBe(true);
        const first = O.getOrThrow(A.get(writes, 1));
        const second = O.getOrThrow(A.get(writes, 2));
        const graph = O.getOrThrow(A.get(writes, 3));
        expect(first.createOnly).toBe(true);
        expect(second.createOnly).toBe(true);
        expect(first.source).toContain(decision);
        expect(graph.expectedSource).toBe(original);
        expect(graph.source).toContain("# beep-ontology-evidence");
        const reopened = yield* tools.openInspect(OpenInspectRequest.make({ path: filePath }));
        expect(reopened.fingerprint).toBe(changed.currentFingerprint);
        const history = yield* readCommittedOntologyEvidence(ReadOntologyFileRequest.make({ path: filePath }));
        expect(history).toHaveLength(1);
        const stale = yield* tools.proposeChangeBatch(request, actor).pipe(Effect.flip);
        expect(stale._tag).toBe("OntologyCasConflict");
        const noOp = yield* tools
          .proposeChangeBatch(
            ProposeChangeBatchRequest.make({ ...request, expectedFingerprint: reopened.fingerprint }),
            actor
          )
          .pipe(Effect.flip);
        expect(noOp._tag).toBe("OntologyNoOpRefusal");
        const legacy = yield* tools.proposeChangeBatch(
          ProposeChangeBatchRequest.make({
            path: filePath,
            expectedFingerprint: reopened.fingerprint,
            operations: [
              ChangeOperation.make({
                kind: "addQuad",
                partition: "asserted",
                authorizedBy: decision,
                quad: makeQuad(makeNamedNode("urn:test:second"), makeNamedNode("urn:test:p"), makeLiteral("legacy")),
              }),
            ],
          }),
          actor
        );
        expect(legacy.appliedOperations[0].authorizedBy).toBeUndefined();
      })
    );
  });
  it.layer(fixture, { timeout: "30 seconds" })((it) => {
    it.effect(
      "fences ordinary saves against changes and creates a new destination without copying history",
      Effect.fnUntraced(function* () {
        const state = yield* State;
        const sessions = yield* SessionUseCases;
        const pointer = OntologyMutationEvidence.make({
          id: "00000000-0000-4000-8000-000000000002",
          provPath: OntologyFilePath.make("prior.prov.ttl"),
          datasetPath: OntologyFilePath.make("prior.dataset.ttl"),
        });
        const encoded = yield* encodeMutationEvidence(pointer);
        const header = `# beep-ontology-evidence ${encoded}`;
        const initial = yield* S.encodeEffect(jsonDataset)(makeDataset([]));
        const original = `${header}\n${initial}`;
        state.files.set(filePath, original);
        const { session } = yield* sessions.openFile(
          OpenOntologyFileCommand.make({ path: filePath, sessionId: SessionId.make("desktop") })
        );
        const saved = yield* sessions.saveFile(SaveOntologyFileCommand.make({ path: filePath, session }));
        expect(saved.source).toBe(original);
        const savedWrites = yield* Ref.get(state.writes);
        expect(O.getOrThrow(A.head(savedWrites)).expectedSource).toBe(original);
        const copy = OntologyFilePath.make("copy.ttl");
        const created = yield* sessions.saveFile(SaveOntologyFileCommand.make({ path: copy, session }));
        expect(created.source).not.toContain(header);
        const copiedWrites = yield* Ref.get(state.writes);
        expect(O.getOrThrow(A.last(copiedWrites)).createOnly).toBe(true);
        const changed = `${original}\n`;
        state.files.set(filePath, changed);
        const stale = yield* sessions
          .saveFile(SaveOntologyFileCommand.make({ path: filePath, session, expectedSource: original }))
          .pipe(Effect.flip);
        expect(stale.reason).toBe("writeFailed");
        expect(state.files.get(filePath)).toBe(changed);
        const damaged = "# beep-ontology-evidence invalid\n";
        state.files.set(filePath, damaged);
        const refused = yield* sessions
          .saveFile(SaveOntologyFileCommand.make({ path: filePath, session }))
          .pipe(Effect.flip);
        expect(refused.reason).toBe("readFailed");
        expect(state.files.get(filePath)).toBe(damaged);
        const finalWrites = yield* Ref.get(state.writes);
        expect(finalWrites).toHaveLength(2);
      })
    );
  });
  it.layer(fixture, { timeout: "30 seconds" })((it) => {
    it.effect(
      "rejects malformed and cyclic history while retaining legacy pointer compatibility",
      Effect.fnUntraced(function* () {
        const state = yield* State;
        const request = ReadOntologyFileRequest.make({ path: filePath });
        const initialHistory = yield* readCommittedOntologyEvidence(request);
        expect(initialHistory).toEqual([]);
        state.files.set(filePath, "");
        const emptyHistory = yield* readCommittedOntologyEvidence(request);
        expect(emptyHistory).toEqual([]);
        state.files.set(filePath, "# beep-ontology-evidence invalid\n");
        expect((yield* readCommittedOntologyEvidence(request).pipe(Effect.flip)).reason).toBe("readFailed");
        const legacy = OntologyMutationEvidence.make({
          id: "00000000-0000-4000-8000-000000000001",
          provPath: OntologyFilePath.make("prov.ttl"),
          datasetPath: OntologyFilePath.make("data.ttl"),
        });
        state.files.set(filePath, `# beep-ontology-evidence ${yield* encodeMutationEvidence(legacy)}\n`);
        const legacyHistory = yield* readCommittedOntologyEvidence(request);
        expect(legacyHistory).toEqual([legacy]);
        state.files.set(
          filePath,
          `# beep-ontology-evidence ${yield* encodeMutationEvidence(OntologyMutationEvidence.make({ ...legacy, previousGraphPath: filePath }))}\n`
        );
        expect((yield* readCommittedOntologyEvidence(request).pipe(Effect.flip)).message).toContain("Cycle");
        state.files.set(
          filePath,
          `# beep-ontology-evidence ${yield* encodeMutationEvidence(OntologyMutationEvidence.make({ ...legacy, previousGraphPath: OntologyFilePath.make("missing.ttl") }))}\n`
        );
        expect((yield* readCommittedOntologyEvidence(request).pipe(Effect.flip)).reason).toBe("notFound");
      })
    );
  });
});
