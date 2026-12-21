/**
 * FileSystem-backed ontology sidecar file store.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { resolvePathWithinCanonicalRoot } from "@beep/file-processing/PathSafety";
import { OntologyConfig } from "@beep/ontology-config/server";
import {
  OntologyFilePath,
  OntologyFileStore,
  OntologyFileStoreError,
  ReadOntologyFileResult,
} from "@beep/ontology-use-cases/aggregates/Session";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Eq from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import type { ReadOntologyFileRequest, WriteOntologyFileRequest } from "@beep/ontology-use-cases/aggregates/Session";

const utf8Encoder = new TextEncoder();

const readExistingSource = Effect.fn("Ontology.FileStore.readExistingSource")(
  (fileSystem: FileSystem.FileSystem, target: string) =>
    fileSystem.readFileString(target).pipe(
      Effect.asSome,
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeedNone
      )
    )
);

const publishGraph = Effect.fn("Ontology.FileStore.publishGraph")(function* (
  fileSystem: FileSystem.FileSystem,
  staging: string,
  target: string,
  priorSource: O.Option<string>,
  createOnly: boolean,
  publicationAttempted: Ref.Ref<boolean>
) {
  const publish = createOnly ? fileSystem.link(staging, target) : fileSystem.rename(staging, target);
  yield* Ref.set(publicationAttempted, true);
  yield* publish.pipe(
    Effect.catchCause(
      Effect.fnUntraced(function* (cause) {
        const conflict =
          createOnly && O.exists(Cause.findErrorOption(cause), (error) => error.reason._tag === "AlreadyExists");
        if (conflict) {
          yield* Ref.set(publicationAttempted, false);
        } else {
          const current = yield* readExistingSource(fileSystem, target);
          if (Eq.equals(current, priorSource)) yield* Ref.set(publicationAttempted, false);
        }
        return yield* Effect.failCause(cause);
      })
    )
  );
});

const OntologyWorkspacePathSegment = S.NonEmptyString.check(
  S.isPattern(/^(?!\.{1,2}$).+$/u, {
    identifier: "OntologyWorkspacePathSegmentCheck",
    title: "Ontology Workspace Path Segment",
    description: "Ontology workspace path segments must not be current-directory or parent-directory markers.",
    message: "Ontology workspace path segments must not be '.' or '..'.",
  })
);
const isOntologyWorkspacePathSegment = S.is(OntologyWorkspacePathSegment);

const OntologyWorkspaceFilePathChecks = S.makeFilterGroup(
  [
    S.isPattern(/^(?![\\/])(?![A-Za-z]:)[^\\]+\.ttl$/u, {
      identifier: "OntologyWorkspaceFilePathSyntaxCheck",
      title: "Ontology Workspace File Path Syntax",
      description: "Ontology workspace paths must be root-relative POSIX paths ending in lower-case .ttl.",
      message: "Expected a root-relative POSIX path ending in lower-case .ttl.",
    }),
    S.makeFilter((value: string) => A.every(Str.split("/")(value), isOntologyWorkspacePathSegment), {
      identifier: "OntologyWorkspaceFilePathSegmentCheck",
      title: "Ontology Workspace File Path Segments",
      description: "Ontology workspace paths must not contain empty, current-directory, or parent-directory segments.",
      message: "Ontology workspace paths must not contain empty, '.' or '..' segments.",
    }),
  ],
  {
    identifier: "OntologyWorkspaceFilePathChecks",
    title: "Ontology Workspace File Path",
    description: "A traversal-safe root-relative Turtle document path.",
  }
);

const OntologyWorkspaceFilePath = OntologyFilePath.check(OntologyWorkspaceFilePathChecks);
const decodeOntologyWorkspaceFilePath = S.decodeUnknownEffect(OntologyWorkspaceFilePath);

const readFailure =
  (path: ReadOntologyFileRequest["path"]) =>
  (error: PlatformError.PlatformError): OntologyFileStoreError =>
    error.reason._tag === "NotFound"
      ? OntologyFileStoreError.make({
          reason: "notFound",
          path,
          message: `Ontology sidecar file does not exist: ${path}.`,
        })
      : OntologyFileStoreError.make({
          reason: "readFailed",
          path,
          message: `Failed to read ontology sidecar file: ${path}.`,
        });

const readPathRejected = (path: ReadOntologyFileRequest["path"], message: string): OntologyFileStoreError =>
  OntologyFileStoreError.make({
    reason: "readFailed",
    path,
    message,
  });

const writePathRejected = (path: WriteOntologyFileRequest["path"], message: string): OntologyFileStoreError =>
  OntologyFileStoreError.make({
    reason: "writeFailed",
    path,
    message,
  });

const invalidReadPath = (path: ReadOntologyFileRequest["path"]): OntologyFileStoreError =>
  readPathRejected(path, "Ontology file path must be a traversal-safe root-relative path ending in lower-case .ttl.");

const invalidWritePath = (path: WriteOntologyFileRequest["path"]): OntologyFileStoreError =>
  writePathRejected(path, "Ontology file path must be a traversal-safe root-relative path ending in lower-case .ttl.");

const invalidResolvedReadPath = (path: ReadOntologyFileRequest["path"]): OntologyFileStoreError =>
  readPathRejected(
    path,
    "Ontology file path must resolve to a traversal-safe root-relative path ending in lower-case .ttl."
  );

const invalidResolvedWritePath = (path: WriteOntologyFileRequest["path"]): OntologyFileStoreError =>
  writePathRejected(
    path,
    "Ontology file path must resolve to a traversal-safe root-relative path ending in lower-case .ttl."
  );

const resolveOntologyWorkspaceRoot = Effect.fn("Ontology.FileStore.resolveWorkspaceRoot")(function* (
  fileSystem: FileSystem.FileSystem,
  configuredRoot: string
) {
  const canonicalRoot = yield* fileSystem.realPath(configuredRoot);
  const info = yield* fileSystem.stat(canonicalRoot);

  if (!Eq.equals(info.type, "Directory")) {
    return yield* PlatformError.badArgument({
      module: "FileSystem",
      method: "stat",
      description: `Ontology workspace root is not a directory: ${configuredRoot}`,
    });
  }

  return canonicalRoot;
});

const validateReadPath = (requestPath: ReadOntologyFileRequest["path"]) =>
  decodeOntologyWorkspaceFilePath(requestPath).pipe(Effect.mapError(() => invalidReadPath(requestPath)));

const validateWritePath = (requestPath: WriteOntologyFileRequest["path"]) =>
  decodeOntologyWorkspaceFilePath(requestPath).pipe(Effect.mapError(() => invalidWritePath(requestPath)));

const canonicalRelativePath = (path: Path.Path, canonicalRoot: string, target: string): string =>
  Str.replaceAll(path.sep, "/")(path.relative(canonicalRoot, target));

const validateResolvedReadPath = (
  path: Path.Path,
  canonicalRoot: string,
  target: string,
  requestPath: ReadOntologyFileRequest["path"]
) =>
  decodeOntologyWorkspaceFilePath(canonicalRelativePath(path, canonicalRoot, target)).pipe(
    Effect.as(target),
    Effect.mapError(() => invalidResolvedReadPath(requestPath))
  );

const validateResolvedWritePath = (
  path: Path.Path,
  canonicalRoot: string,
  target: string,
  requestPath: WriteOntologyFileRequest["path"]
) =>
  decodeOntologyWorkspaceFilePath(canonicalRelativePath(path, canonicalRoot, target)).pipe(
    Effect.as(target),
    Effect.mapError(() => invalidResolvedWritePath(requestPath))
  );

const resolveReadPath = (
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  canonicalRoot: string,
  requestPath: ReadOntologyFileRequest["path"]
) =>
  validateReadPath(requestPath).pipe(
    Effect.flatMap((candidate) =>
      resolvePathWithinCanonicalRoot({ canonicalRoot, candidate }).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
        Effect.mapError((error) => readPathRejected(requestPath, error.message)),
        Effect.flatMap((target) => validateResolvedReadPath(path, canonicalRoot, target, requestPath))
      )
    )
  );

const resolveWritePath = (
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  canonicalRoot: string,
  requestPath: WriteOntologyFileRequest["path"]
) =>
  validateWritePath(requestPath).pipe(
    Effect.flatMap((candidate) =>
      resolvePathWithinCanonicalRoot({ canonicalRoot, candidate }).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
        Effect.mapError((error) => writePathRejected(requestPath, error.message)),
        Effect.flatMap((target) => validateResolvedWritePath(path, canonicalRoot, target, requestPath))
      )
    )
  );

/**
 * Build the FileSystem-backed ontology file-store port implementation.
 *
 * **Gotchas**
 *
 * The supplied ontology server configuration must name an existing
 * directory. Requests accept only traversal-safe root-relative paths ending in
 * lower-case `.ttl`.
 *
 * `read` fails with reason `notFound` only when the file is absent; every other read
 * error is `readFailed`. A caller that seeds a starter document must branch on
 * `notFound` alone, or a permission error or transient fault overwrites the
 * user's document with the fixture.
 *
 * **Example** (Build filesystem file store)
 *
 * ```ts
 * import { OntologyConfig, OntologyServerConfig } from "@beep/ontology-config/server"
 * import { makeFileSystemOntologyFileStore } from "@beep/ontology-server/aggregates/Session"
 * import * as Effect from "effect/Effect";
 * const program = makeFileSystemOntologyFileStore().pipe(
 *   Effect.provideService(
 *     OntologyConfig,
 *     OntologyServerConfig.make({ workspaceRoot: "." })
 *   ),
 *   Effect.map((fileStore) => typeof fileStore.read === "function")
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @effects Reads typed ontology server configuration, canonicalizes its workspace root and read targets, and atomically writes Turtle documents within that root.
 * @category services
 * @since 0.0.0
 */
export const makeFileSystemOntologyFileStore = Effect.fn("Ontology.FileStore.makeFileSystem")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { workspaceRoot } = yield* OntologyConfig;
  const canonicalRoot = yield* resolveOntologyWorkspaceRoot(fileSystem, workspaceRoot);

  return OntologyFileStore.of({
    read: Effect.fn("Ontology.FileStore.read")(function* (request: ReadOntologyFileRequest) {
      const safePath = yield* resolveReadPath(fileSystem, path, canonicalRoot, request.path);
      const source = yield* fileSystem.readFileString(safePath).pipe(Effect.mapError(readFailure(request.path)));

      return ReadOntologyFileResult.make({
        path: request.path,
        source,
      });
    }),
    write: Effect.fn("Ontology.FileStore.write")(function* (request: WriteOntologyFileRequest) {
      const publicationAttempted = yield* Ref.make(false);
      const target = yield* resolveWritePath(fileSystem, path, canonicalRoot, request.path);
      const directory = path.dirname(target);
      yield* fileSystem
        .makeDirectory(directory, { recursive: true })
        .pipe(
          Effect.mapError(() =>
            writePathRejected(request.path, `Failed to publish ontology sidecar file: ${request.path}.`)
          )
        );
      yield* resolveWritePath(fileSystem, path, canonicalRoot, request.path);
      yield* Effect.acquireUseRelease(
        fileSystem.makeDirectory(`${target}.lock`, { mode: 0o700 }),
        () =>
          Effect.scoped(
            Effect.gen(function* () {
              const stagingDirectory = yield* fileSystem.makeTempDirectoryScoped({
                directory,
                prefix: ".ontology-write-",
              });
              const checkedStaging = yield* resolvePathWithinCanonicalRoot({
                canonicalRoot,
                candidate: stagingDirectory,
              }).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem), Effect.provideService(Path.Path, path));
              const staging = path.join(checkedStaging, "payload");
              const staged = yield* fileSystem.open(staging, { flag: "wx", mode: 0o600 });
              yield* staged.writeAll(utf8Encoder.encode(request.source));
              yield* staged.sync;
              const finalTarget = yield* resolveWritePath(fileSystem, path, canonicalRoot, request.path);
              const priorSource = yield* readExistingSource(fileSystem, finalTarget);
              if (request.expectedSource !== undefined) {
                if (O.isNone(priorSource) || priorSource.value !== request.expectedSource) {
                  return yield* writePathRejected(request.path, "Ontology source changed before atomic publication.");
                }
              }
              const publish = Str.startsWith(".beep-ontology-evidence-")(path.basename(finalTarget))
                ? fileSystem.link(staging, finalTarget)
                : publishGraph(
                    fileSystem,
                    staging,
                    finalTarget,
                    priorSource,
                    request.createOnly === true,
                    publicationAttempted
                  );
              yield* Effect.uninterruptible(
                Effect.gen(function* () {
                  yield* publish;
                  if (Eq.equals(path.sep, "\\")) return;
                  const parent = yield* fileSystem.open(path.dirname(finalTarget), { flag: "r" });
                  yield* parent.sync;
                })
              );
            })
          ),
        () => fileSystem.remove(`${target}.lock`)
      ).pipe(
        Effect.catchCause(
          Effect.fnUntraced(function* (cause) {
            if (yield* Ref.get(publicationAttempted)) {
              return yield* OntologyFileStoreError.make({
                reason: "publicationIndeterminate",
                path: request.path,
                ...Struct.pick(request, ["recoveryPath"]),
                message: `Ontology publication may have committed: ${request.path}. Inspect its evidence chain before retrying.${request.recoveryPath === undefined ? "" : ` Prior graph: ${request.recoveryPath}.`}`,
              });
            }
            if (Cause.hasInterruptsOnly(cause)) return yield* Effect.interrupt;
            const error = Cause.findErrorOption(cause);
            return yield* O.isSome(error) && S.is(OntologyFileStoreError)(error.value)
              ? error.value
              : writePathRejected(request.path, `Failed to publish ontology sidecar file: ${request.path}.`);
          })
        )
      );
    }),
  });
});
