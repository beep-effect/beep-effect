import { IRI } from "@beep/identity/Iri";
import { $OntologyServerId } from "@beep/identity/packages";
import { ChangeOperation, OntologyChangeActor } from "@beep/ontology-domain/aggregates/Session";
import { OntologyToolsLive } from "@beep/ontology-server/tools";
import {
  OntologyFilePath,
  OntologyFileStore,
  OntologyMutationEvidence,
  WriteOntologyFileRequest,
} from "@beep/ontology-use-cases/aggregates/Session";
import {
  OntologyToolService,
  OpenInspectRequest,
  ProposeChangeBatchRequest,
  RepairOntologyRequest,
  ValidateOntologyRequest,
} from "@beep/ontology-use-cases/tools";
import { makeLiteral, makeNamedNode, makeQuad } from "@beep/rdf/Rdf";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { it } from "@beep/test-runner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $OntologyServerId.create("test/OntologyDurability");
const Fault = LiteralKit(["none", "prov", "dataset", "sync", "mkdir", "stale", "save", "crash"]);
const actor = OntologyChangeActor.make("urn:beep:test:durability-actor");
const authorizedBy = IRI.make("urn:beep:execution-authority:decision:durability-fixture");
const ontologyPath = OntologyFilePath.make("ontology.ttl");
const source = "@prefix ex: <https://example.test/> .\nex:alice a ex:Person .\n";
const repairSource = `${source}@prefix sh: <http://www.w3.org/ns/shacl#> .
ex:PersonShape a sh:NodeShape ; sh:targetClass ex:Person ; sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:hasValue "Unknown" ] .
`;
const competingSource = '@prefix ex: <https://example.test/> .\nex:competitor ex:value "do not overwrite" .\n';
class Fixture extends Context.Service<
  Fixture,
  {
    readonly root: string;
    readonly source: string;
    readonly fs: FileSystem.FileSystem;
    readonly fault: Ref.Ref<typeof Fault.Type>;
    readonly events: Ref.Ref<ReadonlyArray<string>>;
  }
>()($I`Fixture`) {}

const injected = () =>
  PlatformError.badArgument({ module: "FileSystem", method: "write", description: "injected evidence failure" });
const nativePlatform = Layer.merge(NodeFileSystem.layer, NodePath.layer);
const fixtureLayer = (entrypoint: "proposal" | "repair") =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ontology-durability-" });
      const initial = entrypoint === "repair" ? repairSource : source;
      const graphPath = path.join(root, ontologyPath);
      yield* fs.writeFileString(graphPath, initial);
      const fault = yield* Ref.make<typeof Fault.Type>("none");
      const events = yield* Ref.make<ReadonlyArray<string>>([]);
      const wrapped = FileSystem.FileSystem.of({
        ...fs,
        makeDirectory: Effect.fn("Durability.makeDirectory")(function* (target, options) {
          if ((yield* Ref.get(fault)) === "mkdir") return yield* injected();
          yield* fs.makeDirectory(target, options);
        }),
        open: Effect.fn("Durability.open")(function* (target, options) {
          const file = yield* fs.open(target, options);
          return {
            [FileSystem.FileTypeId]: FileSystem.FileTypeId,
            stat: file.stat,
            sync: Effect.gen(function* () {
              if ((yield* Ref.get(fault)) === "sync") return yield* injected();
              yield* file.sync;
              yield* Ref.update(events, A.append(target === root ? "sync-directory" : "sync-payload"));
            }),
            seek: Effect.fn("Durability.seek")((offset, from) => file.seek(offset, from)),
            read: Effect.fn("Durability.read")((buffer, options) => file.read(buffer, options)),
            readAlloc: Effect.fn("Durability.readAlloc")((size, options) => file.readAlloc(size, options)),
            truncate: Effect.fn("Durability.truncate")((length) => file.truncate(length)),
            write: Effect.fn("Durability.write")((buffer) => file.write(buffer)),
            writeAll: Effect.fn("Durability.writeAll")((buffer) => file.writeAll(buffer)),
          } satisfies FileSystem.File;
        }),
        link: Effect.fn("Durability.link")(function* (from, to) {
          const current = yield* Ref.get(fault);
          const kind = Str.endsWith(".prov.ttl")(to) ? "prov" : "dataset";
          if (current === kind) return yield* injected();
          yield* fs.link(from, to);
          yield* Ref.update(events, A.append(`link-${kind}`));
          if (current === "stale" && kind === "dataset") yield* fs.writeFileString(graphPath, competingSource);
        }),
        rename: Effect.fn("Durability.rename")(function* (from, to) {
          const current = yield* Ref.get(fault);
          if (to === graphPath) {
            if (current === "save") return yield* injected();
            if (current === "crash") return yield* Effect.interrupt;
            const staged = yield* fs.readFileString(from);
            const pointer = A.head(Str.split("\n")(staged)).pipe(
              O.getOrThrow,
              Str.slice("# beep-ontology-evidence ".length)
            );
            const evidence = yield* S.decodeEffect(S.fromJsonString(OntologyMutationEvidence))(pointer).pipe(
              Effect.orDie
            );
            const journalBeforeGraph = yield* fs.readFileString(path.join(root, evidence.provPath));
            expect(journalBeforeGraph).toContain(authorizedBy);
            const datasetBeforeGraph = yield* fs.readFileString(path.join(root, evidence.datasetPath));
            expect(datasetBeforeGraph).toContain("dataset");
            yield* Ref.update(events, A.append("graph-rename"));
          }
          yield* fs.rename(from, to);
        }),
      });
      return OntologyToolsLive.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: root }))),
        Layer.provide(Layer.mergeAll(Layer.succeed(FileSystem.FileSystem, wrapped), NodePath.layer)),
        Layer.provideMerge(Layer.succeed(Fixture, { root, source: initial, fs, fault, events }))
      );
    })
  );

const mutate = Effect.fnUntraced(function* (entrypoint: "proposal" | "repair") {
  const tools = yield* OntologyToolService;
  if (entrypoint === "repair") {
    const validated = yield* tools.validate(ValidateOntologyRequest.make({ path: ontologyPath }));
    const proposal = yield* Effect.fromOption(A.head(validated.result.repairs));
    return yield* tools.repair(
      RepairOntologyRequest.make({
        path: ontologyPath,
        expectedFingerprint: validated.fingerprint,
        proposalId: proposal.id,
      }),
      actor,
      authorizedBy
    );
  }
  const opened = yield* tools.openInspect(OpenInspectRequest.make({ path: ontologyPath }));
  return yield* tools.proposeChangeBatch(
    ProposeChangeBatchRequest.make({
      path: ontologyPath,
      expectedFingerprint: opened.fingerprint,
      operations: [
        ChangeOperation.make({
          kind: "addQuad",
          partition: "asserted",
          quad: makeQuad(
            makeNamedNode("https://example.test/alice"),
            makeNamedNode("https://example.test/name"),
            makeLiteral("Alice")
          ),
        }),
      ],
    }),
    actor,
    authorizedBy
  );
});

describe("durable ontology mutation evidence", () => {
  for (const entrypoint of S.Literals(["proposal", "repair"]).literals) {
    for (const fault of Fault.literals) {
      it.layer(fixtureLayer(entrypoint).pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
        it.effect(
          `${entrypoint}: ${fault} preserves the commit/evidence boundary`,
          Effect.fnUntraced(function* () {
            const fixture = yield* Fixture;
            const path = yield* Path.Path;
            const nativeFs = yield* FileSystem.FileSystem;
            const probe = path.join(fixture.root, "native-link-probe");
            yield* nativeFs.link(path.join(fixture.root, ontologyPath), probe);
            const linkedBytes = yield* nativeFs.readFileString(probe);
            expect(linkedBytes).toBe(fixture.source);
            yield* nativeFs.remove(probe);
            yield* Ref.set(fixture.fault, fault);
            const result = yield* Effect.exit(mutate(entrypoint));
            const graph = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
            if (fault !== "none") {
              if (fault === "crash") {
                Exit.match(result, {
                  onSuccess: () => expect.fail("interrupted publication returned success"),
                  onFailure: (cause) => expect(Cause.hasInterruptsOnly(cause)).toBe(true),
                });
              } else {
                const failure = yield* Effect.flip(result);
                expect(failure._tag).toBe("OntologyToolExecutionError");
              }
              expect(graph).toBe(fault === "stale" ? competingSource : fixture.source);
              const names = yield* fixture.fs.readDirectory(fixture.root);
              expect(A.some(names, Str.endsWith(".lock"))).toBe(false);
              if (fault === "save" || fault === "crash" || fault === "stale") {
                const journals = A.filter(names, Str.endsWith(".prov.ttl"));
                expect(journals).toHaveLength(1);
                const first = yield* Effect.fromOption(A.head(journals));
                const preparedJournal = yield* fixture.fs.readFileString(path.join(fixture.root, first));
                expect(preparedJournal).toContain(authorizedBy);
                expect(preparedJournal).toContain("# Prepared mutation");
                expect(graph).not.toContain("beep-ontology-evidence");
              }
              return;
            }
            yield* result;
            const events = yield* Ref.get(fixture.events);
            expect(events).toEqual([
              "sync-payload",
              "link-prov",
              "sync-directory",
              "sync-payload",
              "link-dataset",
              "sync-directory",
              "sync-payload",
              "graph-rename",
              "sync-directory",
            ]);
            const pointer = A.head(Str.split("\n")(graph)).pipe(
              O.getOrThrow,
              Str.slice("# beep-ontology-evidence ".length)
            );
            const evidence = yield* S.decodeEffect(S.fromJsonString(OntologyMutationEvidence))(pointer);
            const journal = yield* fixture.fs.readFileString(path.join(fixture.root, evidence.provPath));
            expect(journal).toContain(authorizedBy);
            const fileStore = yield* OntologyFileStore;
            const failure = yield* fileStore
              .write(WriteOntologyFileRequest.make({ path: evidence.provPath, source: "must not replace" }))
              .pipe(Effect.flip);
            expect(failure.reason).toBe("writeFailed");
            const retainedJournal = yield* fixture.fs.readFileString(path.join(fixture.root, evidence.provPath));
            expect(retainedJournal).toBe(journal);
            const alias = OntologyFilePath.make("evidence-alias.ttl");
            yield* fixture.fs.symlink(evidence.provPath, path.join(fixture.root, alias));
            const aliasFailure = yield* fileStore
              .write(WriteOntologyFileRequest.make({ path: alias, source: "must not replace through alias" }))
              .pipe(Effect.flip);
            expect(aliasFailure.reason).toBe("writeFailed");
            const originalJournal = yield* fixture.fs.readFileString(path.join(fixture.root, evidence.provPath));
            expect(originalJournal).toBe(journal);
            const tools = yield* OntologyToolService;
            const reopened = yield* tools.openInspect(OpenInspectRequest.make({ path: ontologyPath }));
            expect(reopened.fingerprint).toBeTruthy();
            const lockPath = path.join(fixture.root, `${ontologyPath}.lock`);
            yield* fixture.fs.makeDirectory(lockPath);
            const locked = yield* fileStore
              .write(
                WriteOntologyFileRequest.make({ path: ontologyPath, source: "must not write", expectedSource: graph })
              )
              .pipe(Effect.flip);
            expect(locked.reason).toBe("writeFailed");
            const lockStillExists = yield* fixture.fs.exists(lockPath);
            expect(lockStillExists).toBe(true);
            const unchanged = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
            expect(unchanged).toBe(graph);
            yield* fixture.fs.remove(lockPath);
            expect(graph).toContain(evidence.id);
          }),
          { timeout: 120_000 }
        );
      });
    }
  }
});
