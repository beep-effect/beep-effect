import * as NodeURL from "node:url";
import { IRI } from "@beep/identity/Iri";
import { $OntologyServerId } from "@beep/identity/packages";
import { ChangeOperation, OntologyChangeActor, SessionId } from "@beep/ontology-domain/aggregates/Session";
import { OntologyToolsLive } from "@beep/ontology-server/tools";
import {
  OntologyFilePath,
  OntologyFileStore,
  OntologyMutationEvidence,
  OpenOntologyFileCommand,
  ReadOntologyFileRequest,
  readCommittedOntologyEvidence,
  SaveOntologyFileCommand,
  SessionUseCases,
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
import { it } from "@beep/test-runner";
import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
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
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { OntologyToolServiceShape } from "@beep/ontology-use-cases/tools";

const $I = $OntologyServerId.create("test/OntologyDurability");
const decodeMutationEvidence = S.decodeEffect(S.fromJsonString(OntologyMutationEvidence));
const publicationCases = S.Literals([
  "none",
  "previous",
  "prov",
  "dataset",
  "sync",
  "mkdir",
  "stale",
  "save",
  "crash",
  "directory-open",
  "directory-sync",
  "rename-ack",
  "rename-unreadable",
  "cleanup",
  "staging-cleanup",
  "post-read",
  "prepublish-read",
]).literals;
const creationCases = S.Literals([
  "none",
  "stale",
  "link-ack",
  "link-interrupt",
  "directory-open",
  "directory-sync",
  "cleanup",
  "staging-cleanup",
]).literals;
type PublicationFault = (typeof publicationCases)[number];
type FileFault = PublicationFault | (typeof creationCases)[number];
const graphPublished = (events: ReadonlyArray<string>) =>
  A.contains(events, "graph-rename") || A.contains(events, "graph-link");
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
    readonly fault: Ref.Ref<FileFault>;
    readonly events: Ref.Ref<ReadonlyArray<string>>;
    readonly afterGraphWrite: Ref.Ref<Effect.Effect<void>>;
  }
>()($I`Fixture`) {}
class PeerTools extends Context.Service<PeerTools, OntologyToolServiceShape>()($I`PeerTools`) {}

const injected = () =>
  PlatformError.badArgument({ module: "FileSystem", method: "write", description: "injected evidence failure" });
const nativePlatform = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.merge(NodeFileSystem.layer, NodePath.layer))
);
const fixtureLayer = (entrypoint: "desktop" | "proposal" | "repair", windows = false) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const storePath = windows && path.sep !== "\\" ? Path.Path.of({ ...path, sep: "\\" }) : path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ontology-durability-" });
      const initial = entrypoint === "repair" ? repairSource : source;
      const graphPath = path.join(root, ontologyPath);
      yield* fs.writeFileString(graphPath, initial);
      const fault = yield* Ref.make<FileFault>("none");
      const events = yield* Ref.make<ReadonlyArray<string>>([]);
      const afterGraphWrite = yield* Ref.make<Effect.Effect<void>>(Effect.void);
      const linkGraph = Effect.fn("Durability.linkGraph")(function* (from: string, current: FileFault) {
        if (current === "stale") yield* fs.writeFileString(graphPath, competingSource);
        yield* fs.link(from, graphPath);
        yield* Ref.update(events, A.append("graph-link"));
        if (current === "link-ack") return yield* injected();
        if (current === "link-interrupt") return yield* Effect.interrupt;
      });
      const wrapped = FileSystem.FileSystem.of({
        ...fs,
        makeTempDirectoryScoped: Effect.fn("Durability.makeTempDirectoryScoped")((options) =>
          Effect.acquireRelease(fs.makeTempDirectory(options), (directory) =>
            Effect.gen(function* () {
              yield* fs.remove(directory, { recursive: true });
              const recorded = yield* Ref.get(events);
              if (graphPublished(recorded) && (yield* Ref.get(fault)) === "staging-cleanup") return yield* injected();
            }).pipe(Effect.orDie)
          )
        ),
        readFileString: Effect.fn("Durability.readFileString")(function* (target, encoding) {
          const current = yield* Ref.get(fault);
          const recorded = yield* Ref.get(events);
          if (
            target === graphPath &&
            (((current === "post-read" || current === "rename-unreadable") && A.contains(recorded, "graph-rename")) ||
              (current === "prepublish-read" && A.contains(recorded, "link-dataset")))
          ) {
            yield* Ref.update(
              events,
              A.append(current === "prepublish-read" ? "read-failed-before-rename" : "read-failed-after-rename")
            );
            return yield* injected();
          }
          return yield* fs.readFileString(target, encoding);
        }),
        makeDirectory: Effect.fn("Durability.makeDirectory")(function* (target, options) {
          if ((yield* Ref.get(fault)) === "mkdir") return yield* injected();
          yield* fs.makeDirectory(target, options);
        }),
        open: Effect.fn("Durability.open")(function* (target, options) {
          if (target === root && storePath.sep === "\\") {
            yield* Ref.update(events, A.append("unsupported-directory-open"));
            return yield* injected();
          }
          const recorded = yield* Ref.get(events);
          const published = graphPublished(recorded);
          if (target === root && published && (yield* Ref.get(fault)) === "directory-open") return yield* injected();
          const file = yield* fs.open(target, options);
          return {
            [FileSystem.FileTypeId]: FileSystem.FileTypeId,
            stat: file.stat,
            sync: Effect.gen(function* () {
              if ((yield* Ref.get(fault)) === "sync") return yield* injected();
              if (target === root && published && (yield* Ref.get(fault)) === "directory-sync")
                return yield* injected();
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
          if (to === graphPath) return yield* linkGraph(from, current);
          const kind = Str.endsWith(".previous.ttl")(to)
            ? "previous"
            : Str.endsWith(".prov.ttl")(to)
              ? "prov"
              : "dataset";
          if (current === kind) return yield* injected();
          yield* fs.link(from, to);
          yield* Ref.update(events, A.append(`link-${kind}`));
          if (current === "stale" && kind === "dataset") yield* fs.writeFileString(graphPath, competingSource);
        }),
        rename: Effect.fn("Durability.rename")(function* (from, to) {
          if (to !== graphPath) return yield* fs.rename(from, to);
          const current = yield* Ref.get(fault);
          if (current === "save") return yield* injected();
          if (current === "crash") return yield* Effect.interrupt;
          if (entrypoint !== "desktop") {
            const staged = yield* fs.readFileString(from);
            const pointer = A.head(Str.split("\n")(staged)).pipe(
              O.getOrThrow,
              Str.slice("# beep-ontology-evidence ".length)
            );
            const evidence = yield* decodeMutationEvidence(pointer).pipe(Effect.orDie);
            const journalBeforeGraph = yield* fs.readFileString(path.join(root, evidence.provPath));
            expect(journalBeforeGraph).toContain(authorizedBy);
            const datasetBeforeGraph = yield* fs.readFileString(path.join(root, evidence.datasetPath));
            expect(datasetBeforeGraph).toContain("dataset");
          }
          yield* fs.rename(from, to);
          yield* Ref.update(events, A.append("graph-rename"));
          if (current === "rename-ack" || current === "rename-unreadable") return yield* injected();
        }),
        remove: Effect.fn("Durability.remove")(function* (target, options) {
          yield* fs.remove(target, options);
          if (target === `${graphPath}.lock` && (yield* Ref.get(fault)) === "cleanup") return yield* injected();
          if (target === `${graphPath}.lock`) yield* yield* Ref.getAndSet(afterGraphWrite, Effect.void);
        }),
      });
      const toolsLayer = OntologyToolsLive.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: root }))),
        Layer.provide(
          Layer.mergeAll(Layer.succeed(FileSystem.FileSystem, wrapped), Layer.succeed(Path.Path, storePath))
        ),
        Layer.provideMerge(Layer.succeed(Fixture, { root, source: initial, fs, fault, events, afterGraphWrite }))
      );
      const primary = yield* Layer.build(toolsLayer);
      const peer = yield* Layer.build(toolsLayer);
      return Layer.merge(
        Layer.succeedContext(primary),
        Layer.succeed(PeerTools, Context.get(peer, OntologyToolService))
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

const isIndeterminate = S.is(
  S.Literals(["directory-open", "directory-sync", "rename-ack", "rename-unreadable", "cleanup", "staging-cleanup"])
);
const isDirectoryFault = S.is(S.Literals(["directory-open", "directory-sync"]));
const expectsSuccessfulPublication = (path: Path.Path, fault: FileFault) =>
  fault === "none" || fault === "post-read" || (path.sep === "\\" && isDirectoryFault(fault));

const exercisePublication = Effect.fnUntraced(function* (entrypoint: "proposal" | "repair", fault: PublicationFault) {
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
  return { result, graph, fault };
});

type Publication = Effect.Success<ReturnType<typeof exercisePublication>>;

const checkIndeterminatePublication = Effect.fnUntraced(function* ({ result, graph, fault }: Publication) {
  const fixture = yield* Fixture;
  const path = yield* Path.Path;
  const failure = yield* Effect.flip(result);
  expect(failure._tag).toBe("OntologyToolExecutionError");
  if (failure._tag === "OntologyToolExecutionError") expect(failure.operation).toBe("publication-indeterminate");
  const pointer = A.head(Str.split("\n")(graph)).pipe(O.getOrThrow, Str.slice("# beep-ontology-evidence ".length));
  const evidence = yield* decodeMutationEvidence(pointer);
  const prior = yield* Effect.fromOption(O.fromUndefinedOr(evidence.previousGraphPath));
  const before = yield* fixture.fs.readFileString(path.join(fixture.root, prior));
  expect(before).toBe(fixture.source);
  expect(failure.message).toContain(prior);
  const journal = yield* fixture.fs.readFileString(path.join(fixture.root, evidence.provPath));
  expect(journal).toContain(authorizedBy);
  if (fault === "rename-unreadable") {
    const recorded = yield* Ref.get(fixture.events);
    expect(recorded).toContain("read-failed-after-rename");
  }
});

const checkRejectedPublication = Effect.fnUntraced(function* ({ result, graph, fault }: Publication) {
  const fixture = yield* Fixture;
  const path = yield* Path.Path;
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
});

const checkCommittedPublication = Effect.fnUntraced(function* ({ result, graph }: Publication) {
  const fixture = yield* Fixture;
  const path = yield* Path.Path;
  yield* result;
  const events = yield* Ref.get(fixture.events);
  const directorySync = path.sep === "\\" ? [] : ["sync-directory"];
  expect(events).toEqual([
    "sync-payload",
    "link-previous",
    ...directorySync,
    "sync-payload",
    "link-prov",
    ...directorySync,
    "sync-payload",
    "link-dataset",
    ...directorySync,
    "sync-payload",
    "graph-rename",
    ...directorySync,
  ]);
  const pointer = A.head(Str.split("\n")(graph)).pipe(O.getOrThrow, Str.slice("# beep-ontology-evidence ".length));
  const evidence = yield* decodeMutationEvidence(pointer);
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
  yield* Ref.set(fixture.fault, "none");
  const reopened = yield* tools.openInspect(OpenInspectRequest.make({ path: ontologyPath }));
  expect(reopened.fingerprint).toBeTruthy();
  const lockPath = path.join(fixture.root, `${ontologyPath}.lock`);
  yield* fixture.fs.makeDirectory(lockPath);
  const locked = yield* fileStore
    .write(WriteOntologyFileRequest.make({ path: ontologyPath, source: "must not write", expectedSource: graph }))
    .pipe(Effect.flip);
  expect(locked.reason).toBe("writeFailed");
  const lockStillExists = yield* fixture.fs.exists(lockPath);
  expect(lockStillExists).toBe(true);
  const unchanged = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
  expect(unchanged).toBe(graph);
  yield* fixture.fs.remove(lockPath);
  expect(graph).toContain(evidence.id);
});

const saveDesktop = Effect.fnUntraced(function* () {
  const sessions = yield* SessionUseCases;
  const opened = yield* sessions.openFile(
    OpenOntologyFileCommand.make({ path: ontologyPath, sessionId: SessionId.make("desktop-replace") })
  );
  return yield* sessions.saveFile(SaveOntologyFileCommand.make({ path: ontologyPath, session: opened.session }));
});

describe("durable ontology mutation evidence", () => {
  for (const entrypoint of S.Literals(["desktop", "proposal", "repair"]).literals) {
    it.layer(fixtureLayer(entrypoint, true).pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })(
      (it) => {
        it.effect(
          `Windows filesystem: ${entrypoint} syncs staging and publishes without a directory handle`,
          Effect.fnUntraced(function* () {
            const fixture = yield* Fixture;
            const path = yield* Path.Path;
            const target = path.join(fixture.root, ontologyPath);
            yield* Ref.set(fixture.fault, "sync");
            if (entrypoint === "desktop") {
              const failure = yield* Effect.flip(saveDesktop());
              expect(failure.reason).toBe("writeFailed");
            } else {
              const failure = yield* Effect.flip(mutate(entrypoint));
              expect(failure._tag).toBe("OntologyToolExecutionError");
            }
            const fs = yield* FileSystem.FileSystem;
            const unchanged = yield* fs.readFileString(target);
            expect(unchanged).toBe(fixture.source);
            const files = yield* fs.readDirectory(fixture.root);
            expect(files).toEqual([ontologyPath]);
            const original = path.join(fixture.root, "original.ttl");
            yield* fs.link(target, original);
            yield* Ref.set(fixture.fault, "none");
            if (entrypoint === "desktop") {
              const saved = yield* saveDesktop();
              const bytes = yield* fs.readFileString(target);
              expect(bytes).toBe(saved.source);
            } else {
              yield* mutate(entrypoint);
              const bytes = yield* fs.readFileString(target);
              expect(bytes).toContain("# beep-ontology-evidence ");
            }
            const retained = yield* fs.readFileString(original);
            expect(retained).toBe(fixture.source);
            yield* fs.remove(original);
            const events = yield* Ref.get(fixture.events);
            const evidence = [
              "sync-payload",
              "link-previous",
              "sync-payload",
              "link-prov",
              "sync-payload",
              "link-dataset",
            ];
            expect(events).toEqual([...(entrypoint === "desktop" ? [] : evidence), "sync-payload", "graph-rename"]);
          })
        );
      }
    );
  }
  for (const fault of creationCases) {
    it.layer(fixtureLayer("proposal").pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
      it.effect(
        `desktop creation: ${fault} distinguishes rejection from uncertain publication`,
        Effect.fnUntraced(function* () {
          const fixture = yield* Fixture;
          const sessions = yield* SessionUseCases;
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const target = path.join(fixture.root, ontologyPath);
          const original = path.join(fixture.root, "original.ttl");
          const opened = yield* sessions.openFile(
            OpenOntologyFileCommand.make({ path: ontologyPath, sessionId: SessionId.make("desktop-create") })
          );
          yield* fs.link(target, original);
          yield* fs.remove(target);
          yield* Ref.set(fixture.fault, fault);
          const result = yield* Effect.exit(
            sessions.saveFile(SaveOntologyFileCommand.make({ path: ontologyPath, session: opened.session }))
          );
          const contents = yield* fs.readFileString(target);
          const retained = yield* fs.readFileString(original);
          expect(retained).toBe(fixture.source);
          if (expectsSuccessfulPublication(path, fault)) {
            const saved = yield* result;
            expect(contents).toBe(saved.source);
          } else {
            const failure = yield* Effect.flip(result);
            expect(failure.reason).toBe(fault === "stale" ? "writeFailed" : "publicationIndeterminate");
            if (fault === "stale") expect(contents).toBe(competingSource);
            else expect(contents).toContain("alice");
          }
          yield* fs.remove(original);
          const files = yield* fs.readDirectory(fixture.root);
          expect(files).toEqual([ontologyPath]);
        })
      );
    });
  }
  for (const entrypoint of S.Literals(["proposal", "repair"]).literals) {
    for (const fault of publicationCases) {
      it.layer(fixtureLayer(entrypoint).pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
        it.effect(
          `${entrypoint}: ${fault} preserves the commit/evidence boundary`,
          Effect.fnUntraced(function* () {
            const publication = yield* exercisePublication(entrypoint, fault);
            const path = yield* Path.Path;
            if (expectsSuccessfulPublication(path, fault)) return yield* checkCommittedPublication(publication);
            if (isIndeterminate(fault)) return yield* checkIndeterminatePublication(publication);
            return yield* checkRejectedPublication(publication);
          }),
          { timeout: 120_000 }
        );
      });
    }
  }
  for (const entrypoint of S.Literals(["proposal", "repair"]).literals) {
    it.layer(fixtureLayer(entrypoint).pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
      it.effect(
        `${entrypoint}: returns its committed snapshot after an independent writer commits`,
        Effect.fnUntraced(function* () {
          const fixture = yield* Fixture;
          const peer = yield* PeerTools;
          const primary = yield* OntologyToolService;
          expect(peer).not.toBe(primary);
          const path = yield* Path.Path;
          const nativeFs = yield* FileSystem.FileSystem;
          const probe = path.join(fixture.root, "peer-link-probe");
          yield* nativeFs.link(path.join(fixture.root, ontologyPath), probe);
          yield* nativeFs.remove(probe);
          const firstFingerprint = yield* Ref.make(O.none<string>());
          const laterFingerprint = yield* Ref.make(O.none<string>());
          const firstQuadCount = yield* Ref.make(0);
          yield* Ref.set(
            fixture.afterGraphWrite,
            Effect.gen(function* () {
              const opened = yield* peer.openInspect(OpenInspectRequest.make({ path: ontologyPath }));
              yield* Ref.set(firstFingerprint, O.some(opened.fingerprint));
              const ownValidation = yield* peer.validate(ValidateOntologyRequest.make({ path: ontologyPath }));
              yield* Ref.set(firstQuadCount, ownValidation.result.dataQuadCount);
              const later = yield* peer.proposeChangeBatch(
                ProposeChangeBatchRequest.make({
                  path: ontologyPath,
                  expectedFingerprint: opened.fingerprint,
                  operations: [
                    ChangeOperation.make({
                      kind: "addQuad",
                      partition: "asserted",
                      quad: makeQuad(
                        makeNamedNode("https://example.test/bob"),
                        makeNamedNode("https://example.test/name"),
                        makeLiteral("Bob")
                      ),
                    }),
                  ],
                }),
                actor,
                authorizedBy
              );
              yield* Ref.set(laterFingerprint, O.some(later.currentFingerprint));
            }).pipe(Effect.orDie)
          );
          const response = yield* mutate(entrypoint);
          const change = "change" in response ? response.change : response;
          const first = yield* Ref.get(firstFingerprint);
          const last = yield* Ref.get(laterFingerprint);
          expect(change.currentFingerprint).toBe(O.getOrThrow(first));
          expect(change.currentFingerprint).not.toBe(O.getOrThrow(last));
          if ("validation" in response) {
            const firstCount = yield* Ref.get(firstQuadCount);
            expect(response.validation.dataQuadCount).toBe(firstCount);
            const later = yield* peer.validate(ValidateOntologyRequest.make({ path: ontologyPath }));
            expect(later.result.dataQuadCount).toBe(response.validation.dataQuadCount + 1);
          }
        })
      );
    });
    it.layer(fixtureLayer(entrypoint).pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
      it.effect(
        `${entrypoint}: recovers committed history after a desktop save and an abandoned attempt`,
        Effect.fnUntraced(function* () {
          const fixture = yield* Fixture;
          const tools = yield* OntologyToolService;
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const probe = path.join(fixture.root, "restart-link-probe");
          yield* fs.link(path.join(fixture.root, ontologyPath), probe);
          yield* fs.remove(probe);
          yield* mutate(entrypoint);
          const sessions = yield* SessionUseCases;
          const historyRequest = ReadOntologyFileRequest.make({ path: ontologyPath });
          const history = yield* readCommittedOntologyEvidence(historyRequest);
          expect(history).toHaveLength(1);
          const desktop = yield* sessions.openFile(
            OpenOntologyFileCommand.make({ path: ontologyPath, sessionId: SessionId.make("desktop-save") })
          );
          yield* sessions.saveFile(SaveOntologyFileCommand.make({ path: ontologyPath, session: desktop.session }));
          const savedHistory = yield* readCommittedOntologyEvidence(historyRequest);
          expect(savedHistory).toEqual(history);
          const quad = makeQuad(
            makeNamedNode("https://example.test/carol"),
            makeNamedNode("https://example.test/name"),
            makeLiteral("Carol")
          );
          const next = Effect.fnUntraced(function* (kind: "addQuad" | "removeQuad") {
            const opened = yield* tools.openInspect(OpenInspectRequest.make({ path: ontologyPath }));
            return yield* tools.proposeChangeBatch(
              ProposeChangeBatchRequest.make({
                path: ontologyPath,
                expectedFingerprint: opened.fingerprint,
                operations: [ChangeOperation.make({ kind, partition: "asserted", quad })],
              }),
              actor,
              authorizedBy
            );
          });
          yield* Ref.set(fixture.fault, "save");
          const abandoned = yield* next("addQuad").pipe(Effect.flip);
          expect(abandoned._tag).toBe("OntologyToolExecutionError");
          yield* Ref.set(fixture.fault, "none");
          yield* next("addQuad");
          yield* next("removeQuad");
          const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
          const recovered = yield* spawner.string(
            ChildProcess.make("bun", [
              NodeURL.fileURLToPath(new URL("./fixtures/recover-evidence.ts", import.meta.url)),
              fixture.root,
            ])
          );
          const decodeJournals = S.String.pipe(S.Array, S.fromJsonString, S.decodeEffect);
          const journals = yield* decodeJournals(recovered);
          expect(journals).toHaveLength(3);
          for (const journal of journals) expect(journal).toContain(authorizedBy);
          const files = yield* fixture.fs.readDirectory(fixture.root);
          const prepared = A.filter(files, Str.endsWith(".prov.ttl"));
          expect(prepared).toHaveLength(4);
        }),
        { timeout: 120_000 }
      );
    });
  }
  it.layer(fixtureLayer("proposal").pipe(Layer.provideMerge(nativePlatform)), { timeout: "60 seconds" })((it) => {
    it.effect(
      "legacy writes distinguish unreadable prior state from uncertain acknowledgement",
      Effect.fnUntraced(function* () {
        const fixture = yield* Fixture;
        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;
        const probe = path.join(fixture.root, "legacy-link-probe");
        yield* fs.link(path.join(fixture.root, ontologyPath), probe);
        yield* fs.remove(probe);
        yield* mutate("proposal");
        const original = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
        const store = yield* OntologyFileStore;
        yield* Ref.set(fixture.fault, "prepublish-read");
        const rejected = yield* store
          .write(WriteOntologyFileRequest.make({ path: ontologyPath, source: `${original}\n` }))
          .pipe(Effect.flip);
        expect(rejected.reason).toBe("writeFailed");
        const retained = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
        expect(retained).toBe(original);
        yield* Ref.set(fixture.fault, "rename-ack");
        const failure = yield* store
          .write(WriteOntologyFileRequest.make({ path: ontologyPath, source: `${original}\n` }))
          .pipe(Effect.flip);
        expect(failure.reason).toBe("publicationIndeterminate");
        expect(failure.recoveryPath).toBeUndefined();
        const current = yield* fixture.fs.readFileString(path.join(fixture.root, ontologyPath));
        expect(current).toBe(`${original}\n`);
      })
    );
  });
});
