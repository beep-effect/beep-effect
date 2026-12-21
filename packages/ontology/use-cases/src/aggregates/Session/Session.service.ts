/**
 * Ontology session use-case service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $OntologyUseCasesId } from "@beep/identity/packages";
import {
  CreateSessionInput,
  createSession,
  deriveSessionGraphPartitions,
  GraphPartition,
} from "@beep/ontology-domain/aggregates/Session";
import { makeDataset } from "@beep/rdf/Rdf";
import { A } from "@beep/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  OpenOntologyFileResult,
  SaveOntologyFileResult,
  SerializeOntologySessionCommand,
  SerializeOntologySessionResult,
} from "./Session.commands.ts";
import {
  OntologyFileStore,
  OntologyFileStoreError,
  OntologyMutationEvidence,
  ParseTurtleRequest,
  ReadOntologyFileRequest,
  SerializeTurtleRequest,
  TurtleCodec,
  TurtleCodecError,
  WriteOntologyFileRequest,
} from "./Session.ports.ts";
import type { ChangeOperation } from "@beep/ontology-domain/aggregates/Session";
import type { OpenOntologyFileCommand, SaveOntologyFileCommand } from "./Session.commands.ts";

const $I = $OntologyUseCasesId.create("aggregates/Session/Session.service");

/**
 * Reads committed evidence newest first by following immutable prior graph snapshots.
 *
 * **Example** (Recover published history)
 *
 * ```ts
 * import { readCommittedOntologyEvidence, ReadOntologyFileRequest, OntologyFilePath } from "@beep/ontology-use-cases/aggregates/Session"
 * const history = readCommittedOntologyEvidence(ReadOntologyFileRequest.make({ path: OntologyFilePath.make("graph.ttl") }))
 * console.log(history)
 * ```
 *
 * **Details**
 * Legacy graphs terminate the chain. Unreferenced prepared artifacts are excluded.
 *
 * @category use-cases
 * @since 0.0.0
 */
export const readCommittedOntologyEvidence = Effect.fn("Ontology.readCommittedEvidence")(function* (
  request: ReadOntologyFileRequest
) {
  const fileStore = yield* OntologyFileStore;
  let next = O.some(request.path);
  let visited = HashSet.empty<string>();
  let evidence: ReadonlyArray<OntologyMutationEvidence> = [];
  while (O.isSome(next)) {
    const path = next.value;
    if (HashSet.has(visited, path)) {
      return yield* OntologyFileStoreError.make({
        reason: "readFailed",
        path,
        message: "Cycle in ontology evidence history.",
      });
    }
    visited = HashSet.add(visited, path);
    const file = yield* fileStore.read(ReadOntologyFileRequest.make({ path }));
    const first = A.head(Str.split("\n")(file.source));
    if (O.isNone(first) || !Str.startsWith("# beep-ontology-evidence ")(first.value)) break;
    const pointer = yield* S.decodeEffect(S.fromJsonString(OntologyMutationEvidence))(
      Str.slice("# beep-ontology-evidence ".length)(first.value)
    ).pipe(
      Effect.mapError(() =>
        OntologyFileStoreError.make({ reason: "readFailed", path, message: "Invalid ontology evidence pointer." })
      )
    );
    evidence = A.append(evidence, pointer);
    next = O.fromUndefinedOr(pointer.previousGraphPath);
  }
  return evidence;
});

const serializableSessionDataset = (session: SerializeOntologySessionCommand["session"]) => {
  const partitions = deriveSessionGraphPartitions(session);
  return makeDataset(
    pipe(partitions.asserted.quads, A.appendAll(partitions.ontologies.quads), A.appendAll(partitions.shapes.quads))
  );
};

const isPersistableTurtleChange = (change: ChangeOperation): boolean =>
  GraphPartition.match(change.partition, {
    asserted: () => true,
    ontologies: () => false,
    inferred: () => false,
    shapes: () => false,
    provenance: () => false,
  });

const unsupportedPartitionSave = (): TurtleCodecError =>
  TurtleCodecError.make({
    reason: "unsupportedPartition",
    message:
      "Cannot serialize ontology sessions with non-asserted partition changes to Turtle; persist the typed change log or clear derived partition edits first.",
  });

const ensureTurtlePersistable = (command: SerializeOntologySessionCommand): Effect.Effect<void, TurtleCodecError> =>
  A.every(command.session.changeLog, isPersistableTurtleChange) ? Effect.void : Effect.fail(unsupportedPartitionSave());

/**
 * Ontology session use-case service shape.
 *
 * @since 0.0.0
 * @category services
 */
interface SessionUseCasesShape {
  readonly openFile: (
    command: OpenOntologyFileCommand
  ) => Effect.Effect<OpenOntologyFileResult, OntologyFileStoreError | TurtleCodecError>;
  readonly saveFile: (
    command: SaveOntologyFileCommand
  ) => Effect.Effect<SaveOntologyFileResult, OntologyFileStoreError | TurtleCodecError>;
  readonly serialize: (
    command: SerializeOntologySessionCommand
  ) => Effect.Effect<SerializeOntologySessionResult, TurtleCodecError>;
}

/**
 * Build the ontology session use-case implementation from ports.
 *
 * **Example** (Build session use cases)
 *
 * ```ts
 * import { makeSessionUseCases } from "@beep/ontology-use-cases/aggregates/Session"
 *
 * const useCases = makeSessionUseCases()
 *
 * console.log(useCases)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const makeSessionUseCases = Effect.fn("Ontology.SessionUseCases.make")(function* () {
  const fileStore = yield* OntologyFileStore;
  const turtle = yield* TurtleCodec;
  const serializeSession = Effect.fn("Ontology.SessionUseCases.serialize")(function* (
    command: SerializeOntologySessionCommand
  ) {
    yield* ensureTurtlePersistable(command);
    const serialized = yield* turtle.serialize(
      SerializeTurtleRequest.make({
        dataset: serializableSessionDataset(command.session),
        prefixes: command.session.prefixes,
      })
    );

    return SerializeOntologySessionResult.make({
      source: serialized.source,
    });
  });

  return {
    openFile: Effect.fn("Ontology.SessionUseCases.openFile")(function* (command: OpenOntologyFileCommand) {
      const file = yield* fileStore.read(ReadOntologyFileRequest.make({ path: command.path }));
      const parsed = yield* turtle.parse(ParseTurtleRequest.make({ source: file.source, baseIri: command.baseIri }));
      const session = createSession(
        CreateSessionInput.make({
          id: command.sessionId,
          baseDataset: parsed.dataset,
          prefixes: parsed.prefixes,
        })
      );

      return OpenOntologyFileResult.make({
        session,
        path: file.path,
        source: file.source,
      });
    }),
    serialize: serializeSession,
    saveFile: Effect.fn("Ontology.SessionUseCases.saveFile")(function* (command: SaveOntologyFileCommand) {
      const serialized = yield* serializeSession(SerializeOntologySessionCommand.make({ session: command.session }));
      const source =
        command.evidence === undefined
          ? serialized.source
          : `# beep-ontology-evidence ${yield* S.encodeEffect(S.fromJsonString(OntologyMutationEvidence))(
              command.evidence
            ).pipe(
              Effect.mapError(() =>
                TurtleCodecError.make({
                  reason: "serializeFailed",
                  message: "Failed to encode ontology mutation evidence.",
                })
              )
            )}\n${serialized.source}`;
      yield* fileStore.write(
        WriteOntologyFileRequest.make({
          path: command.path,
          source,
          ...(command.expectedSource === undefined ? {} : { expectedSource: command.expectedSource }),
          ...(command.evidence?.previousGraphPath === undefined
            ? {}
            : { recoveryPath: command.evidence.previousGraphPath }),
        })
      );

      return SaveOntologyFileResult.make({ path: command.path, source });
    }),
  } satisfies SessionUseCasesShape;
});

/**
 * Ontology session use-case service tag.
 *
 * **Example** (Yield SessionUseCases service)
 *
 * ```ts
 * import { SessionUseCases } from "@beep/ontology-use-cases/aggregates/Session"
 * import * as Effect from "effect/Effect";
 * const program = Effect.gen(function* () {
 *   const useCases = yield* SessionUseCases
 *   return useCases
 * })
 *
 * console.log(program)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class SessionUseCases extends Context.Service<SessionUseCases, SessionUseCasesShape>()($I`SessionUseCases`) {}

/**
 * Layer for ontology session use cases.
 *
 * **Example** (Log SessionUseCasesLayer)
 *
 * ```ts
 * import { SessionUseCasesLayer } from "@beep/ontology-use-cases/aggregates/Session"
 *
 * console.log(SessionUseCasesLayer)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const SessionUseCasesLayer = Layer.effect(SessionUseCases, makeSessionUseCases());
