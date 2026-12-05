/**
 * A module containing utilities for interacting with the file system.
 *
 * **Details**
 *
 * Alongside the async, layer-bound `makeWaitForFile` helper (built on
 * `effect/FileSystem`), this module provides synchronous, layer-free `Effect`
 * wrappers over Node's `node:fs` sync API. The wrappers mirror effect's
 * `FileSystem` design — failures travel on the typed `PlatformError` channel
 * and `statSync` returns effect's `FileSystem.File.Info` — but execute
 * synchronously, so callers can run them with `Effect.runSync` without
 * providing a `FileSystem` layer. This is the sanctioned home for `node:fs`
 * access; path helpers live in the sibling `Path` module.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $UtilsId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";

const $I = $UtilsId.create("FileSystem");

class NodeFileSystemUnavailableError extends S.TaggedError<
  NodeFileSystemUnavailableError,
  { readonly brand: unique symbol }
>($I`NodeFileSystemUnavailableError`)(
  "NodeFileSystemUnavailableError",
  {
    module: S.tag("node:fs"),
  },
  $I.annoteError<NodeFileSystemUnavailableError>("NodeFileSystemUnavailableError", {
    description: "The cause a sync file system helper fails with when node:fs is unavailable.",
  })
) {}

/**
 * Synchronous `node:fs` handle, resolved lazily via `process.getBuiltinModule`
 * on first call (never via a static Node import) so browser bundles can import
 * this module — and the `@beep/utils` barrel — without evaluating Node
 * builtins. Only invoking a sync wrapper requires a Node-compatible runtime.
 */
type NodeFs = typeof import("node:fs");

let nfsHandle: Option.Option<NodeFs> = Option.none();
const NFS = (): Option.Option<NodeFs> => {
  if (Option.isNone(nfsHandle)) {
    nfsHandle = Option.fromUndefinedOr(globalThis.process?.getBuiltinModule?.("node:fs"));
  }
  return nfsHandle;
};

const withNfs = <A>(
  method: string,
  pathOrDescriptor: string,
  use: (nfs: NodeFs) => A
): Effect.Effect<A, PlatformError.PlatformError> =>
  Effect.suspend(() =>
    Option.match(NFS(), {
      onNone: () =>
        Effect.fail(
          NodeFileSystemUnavailableError.make({ module: "node:fs" }).pipe(toPlatformError(method, pathOrDescriptor))
        ),
      onSome: (nfs) => Effect.try({ try: () => use(nfs), catch: toPlatformError(method, pathOrDescriptor) }),
    })
  );

type NodeStats = import("node:fs").Stats;
type NodeDirent = import("node:fs").Dirent;

const AppendFileSyncEncoding = S.Literals([
  "ascii",
  "utf8",
  "utf-8",
  "utf16le",
  "utf-16le",
  "ucs2",
  "ucs-2",
  "base64",
  "base64url",
  "latin1",
  "binary",
  "hex",
]);

/**
 * Options for {@link appendFileSync}, mirroring Node's `fs.appendFileSync`
 * options object.
 *
 * **Example** (Make append options)
 *
 * ```ts import.meta.vitest name="Make append options"
 * import { AppendFileSyncOptions } from "@beep/utils/FileSystem"
 *
 * const options = AppendFileSyncOptions.make({ encoding: "utf8", flag: "a" })
 * options.flag // => "a"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AppendFileSyncOptions extends S.Opaque<AppendFileSyncOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    encoding: S.optionalKey(AppendFileSyncEncoding).annotateKey({
      description: "Text encoding forwarded to node:fs appendFileSync.",
    }),
    flag: S.optionalKey(S.String).annotateKey({
      description: "File-system flag forwarded to node:fs appendFileSync.",
    }),
    mode: S.optionalKey(S.Int.check(S.isGreaterThanOrEqualTo(0))).annotateKey({
      description: "Non-negative integer file mode forwarded to node:fs appendFileSync.",
    }),
  }).pipe(
    $I.annoteSchema("AppendFileSyncOptions", {
      description: "Options accepted by appendFileSync.",
    })
  )
) {}

/**
 * Options for {@link rmSync}, mirroring the `recursive`/`force` flags of Node's
 * `fs.rmSync`.
 *
 * **Example** (Make recursive force options)
 *
 * ```ts import.meta.vitest name="Make recursive force options"
 * import { RmSyncOptions } from "@beep/utils/FileSystem"
 *
 * const options = RmSyncOptions.make({ recursive: true, force: true })
 * options.force // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RmSyncOptions extends S.Opaque<RmSyncOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    force: S.optionalKey(S.Boolean).annotateKey({
      description: "Whether missing paths should be ignored by node:fs rmSync.",
    }),
    recursive: S.optionalKey(S.Boolean).annotateKey({
      description: "Whether directories should be removed recursively by node:fs rmSync.",
    }),
  }).pipe(
    $I.annoteSchema("RmSyncOptions", {
      description: "Options accepted by rmSync.",
    })
  )
) {}

/**
 * Options for {@link readdirSync}. When `withFileTypes` is `true`, the effect
 * resolves with `node:fs` `Dirent` entries instead of plain name strings.
 *
 * **Example** (Make withFileTypes options)
 *
 * ```ts import.meta.vitest name="Make withFileTypes options"
 * import { ReaddirSyncOptions } from "@beep/utils/FileSystem"
 *
 * const options = ReaddirSyncOptions.make({ withFileTypes: true })
 * options.withFileTypes // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReaddirSyncOptions extends S.Opaque<ReaddirSyncOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    withFileTypes: S.optionalKey(S.Boolean).annotateKey({
      description: "Whether readdirSync should return node:fs Dirent entries instead of names.",
    }),
  }).pipe(
    $I.annoteSchema("ReaddirSyncOptions", {
      description: "Options accepted by readdirSync.",
    })
  )
) {}

/**
 * Maps Node errno codes to effect's normalized `SystemErrorTag`, mirroring the
 * `handleErrnoException` table in `@effect/platform-node-shared`.
 */
const errnoToTag: Record<string, PlatformError.SystemErrorTag> = {
  ENOENT: "NotFound",
  EACCES: "PermissionDenied",
  EEXIST: "AlreadyExists",
  EISDIR: "BadResource",
  ENOTDIR: "BadResource",
  ELOOP: "BadResource",
  EBUSY: "Busy",
};

/**
 * Builds the `Effect.try` `catch` handler that translates a thrown
 * `NodeJS.ErrnoException` into effect's wrapped `PlatformError`. The reason tag
 * is read from `err.code` (defaulting to `"Unknown"`) and the failing
 * `module`/`method`/`pathOrDescriptor`/`syscall` are preserved, mirroring
 * effect's own `handleErrnoException`.
 */
const toPlatformError =
  (method: string, pathOrDescriptor: string | number) =>
  (cause: unknown): PlatformError.PlatformError => {
    const err = cause as NodeJS.ErrnoException;
    const _tag: PlatformError.SystemErrorTag =
      (err?.code !== undefined ? errnoToTag[err.code] : undefined) ?? "Unknown";
    return PlatformError.systemError({
      _tag,
      module: "FileSystem",
      method,
      pathOrDescriptor,
      syscall: err?.syscall,
      cause: err,
    });
  };

/**
 * Ordered predicate table resolving a `node:fs` `Stats` into effect's
 * `File.Type`. Evaluated top-to-bottom; the first matching predicate wins.
 */
const fileTypeTable: ReadonlyArray<readonly [(stats: NodeStats) => boolean, FileSystem.File.Type]> = [
  [(stats) => stats.isFile(), "File"],
  [(stats) => stats.isDirectory(), "Directory"],
  [(stats) => stats.isSymbolicLink(), "SymbolicLink"],
  [(stats) => stats.isBlockDevice(), "BlockDevice"],
  [(stats) => stats.isCharacterDevice(), "CharacterDevice"],
  [(stats) => stats.isFIFO(), "FIFO"],
  [(stats) => stats.isSocket(), "Socket"],
];

const toFileType = (stats: NodeStats): FileSystem.File.Type =>
  pipe(
    A.findFirst(fileTypeTable, ([predicate]) => predicate(stats)),
    Option.map(([, type]) => type),
    Option.getOrElse((): FileSystem.File.Type => "Unknown")
  );

/**
 * Port of `@effect/platform-node-shared`'s `makeFileInfo`: maps a `node:fs`
 * `Stats` into effect's `FileSystem.File.Info`, wrapping nullable timestamps
 * and ids in `Option` and the size in effect's branded `Size`.
 */
const toFileInfo = (stats: NodeStats): FileSystem.File.Info => ({
  type: toFileType(stats),
  mtime: Option.fromNullishOr(stats.mtime),
  atime: Option.fromNullishOr(stats.atime),
  birthtime: Option.fromNullishOr(stats.birthtime),
  dev: BigInt(stats.dev),
  rdev: Option.map(Option.fromNullishOr(stats.rdev), BigInt),
  ino: Option.map(Option.fromNullishOr(stats.ino), BigInt),
  mode: stats.mode,
  nlink: Option.map(Option.fromNullishOr(stats.nlink), BigInt),
  uid: Option.fromNullishOr(stats.uid),
  gid: Option.fromNullishOr(stats.gid),
  size: ByteSize.bytes(stats.size),
  blksize: pipe(Option.fromUndefinedOr(stats.blksize), Option.map(ByteSize.bytes)),
  blocks: Option.map(Option.fromNullishOr(stats.blocks), BigInt),
});

/**
 * Appends `data` to the file at `path`, creating it if it does not exist.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `appendFileSync`. Run it with
 * `Effect.runSync` at a boundary. Failures surface on the wrapped
 * `PlatformError` channel; narrow them via `error.reason._tag`.
 *
 * **Example** (Append log entry)
 *
 * ```ts
 * import { AppendFileSyncOptions, appendFileSync } from "@beep/utils/FileSystem"
 *
 * // Build the effect; run it with `Effect.runSync` at a boundary.
 * const program = appendFileSync("/tmp/beep.log", "entry\n", AppendFileSyncOptions.make({ flag: "a" }))
 * console.log(program)
 * ```
 *
 * @effects Appends bytes to the target file synchronously when the returned
 * effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const appendFileSync: {
  (
    data: string | Uint8Array,
    options?: AppendFileSyncOptions
  ): (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (
    path: string,
    data: string | Uint8Array,
    options?: AppendFileSyncOptions
  ): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  (args) => args.length === 3 || (args.length === 2 && (P.isString(args[1]) || args[1] instanceof Uint8Array)),
  (
    path: string,
    data: string | Uint8Array,
    options?: AppendFileSyncOptions
  ): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("appendFileSync", path, (nfs) => nfs.appendFileSync(path, data, options))
);

/**
 * Reports whether a path exists.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `existsSync`. Because
 * `fs.existsSync` swallows every error and returns `false` instead of throwing,
 * this effect has no failure channel.
 *
 * **Example** (Check path exists)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { existsSync } from "@beep/utils/FileSystem"
 *
 * const exists = Effect.runSync(existsSync("."))
 * console.log(exists)
 * ```
 *
 * @effects Performs a synchronous existence check when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const existsSync = (path: string): Effect.Effect<boolean> =>
  Effect.orDie(withNfs("existsSync", path, (nfs) => nfs.existsSync(path)));

/**
 * Removes the file or directory at `path`, honoring `recursive`/`force`.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `rmSync`. Run it with
 * `Effect.runSync` at a boundary. Failures surface on the wrapped
 * `PlatformError` channel.
 *
 * **Example** (Remove directory recursively)
 *
 * ```ts
 * import { RmSyncOptions, rmSync } from "@beep/utils/FileSystem"
 *
 * const program = rmSync("/tmp/beep-scratch", RmSyncOptions.make({ recursive: true, force: true }))
 * console.log(program)
 * ```
 *
 * @effects Deletes the target path synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const rmSync: {
  (options?: RmSyncOptions): (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (path: string, options?: RmSyncOptions): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  (args) => P.isString(args[0]),
  (path: string, options?: RmSyncOptions): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("rmSync", path, (nfs) => nfs.rmSync(path, options))
);

/**
 * Renames (moves) a path from `oldPath` to `newPath`.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `renameSync`. Run it with
 * `Effect.runSync` at a boundary. Failures surface on the wrapped
 * `PlatformError` channel.
 *
 * **Example** (Rename temporary file)
 *
 * ```ts
 * import { renameSync } from "@beep/utils/FileSystem"
 *
 * const program = renameSync("/tmp/beep-old.txt", "/tmp/beep-new.txt")
 * console.log(program)
 * ```
 *
 * @effects Renames the target path synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const renameSync: {
  (newPath: string): (oldPath: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (oldPath: string, newPath: string): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  2,
  (oldPath: string, newPath: string): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("renameSync", oldPath, (nfs) => nfs.renameSync(oldPath, newPath))
);

function readdirSyncImpl(path: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
function readdirSyncImpl(
  path: string,
  options: { readonly withFileTypes: true }
): Effect.Effect<ReadonlyArray<NodeDirent>, PlatformError.PlatformError>;
function readdirSyncImpl(
  path: string,
  options?: ReaddirSyncOptions | { readonly withFileTypes: true }
): Effect.Effect<ReadonlyArray<string | NodeDirent>, PlatformError.PlatformError> {
  return withNfs(
    "readdirSync",
    path,
    (nfs): ReadonlyArray<string | NodeDirent> =>
      options?.withFileTypes === true ? nfs.readdirSync(path, { withFileTypes: true }) : nfs.readdirSync(path)
  );
}

type ReaddirSyncDataLast = (options: {
  readonly withFileTypes: true;
}) => (path: string) => Effect.Effect<ReadonlyArray<NodeDirent>, PlatformError.PlatformError>;

type ReaddirSyncDataFirst = {
  (path: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
  (
    path: string,
    options: { readonly withFileTypes: true }
  ): Effect.Effect<ReadonlyArray<NodeDirent>, PlatformError.PlatformError>;
};

/**
 * Lists the entries of a directory.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `readdirSync`. By default the
 * effect resolves with entry name strings; pass `{ withFileTypes: true }` to
 * resolve with `node:fs` `Dirent` entries (whose `isDirectory()`/
 * `isSymbolicLink()` predicates support directory walking). Run it with
 * `Effect.runSync` at a boundary; failures surface on the wrapped
 * `PlatformError` channel.
 *
 * **Example** (List directory names)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { readdirSync } from "@beep/utils/FileSystem"
 *
 * const names = Effect.runSync(readdirSync("."))
 * console.log(names.length >= 0)
 * ```
 *
 * @effects Reads the directory synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const readdirSync: ReaddirSyncDataLast & ReaddirSyncDataFirst = dual<ReaddirSyncDataLast, ReaddirSyncDataFirst>(
  (args) => P.isString(args[0]),
  readdirSyncImpl
);

/**
 * Returns effect's `FileSystem.File.Info` for a path.
 *
 * **Details**
 *
 * Synchronous, layer-free wrapper over `node:fs` `statSync`, mapping the
 * resulting `Stats` into effect's `File.Info` (so `info.type === "Directory"`
 * replaces the raw `stats.isDirectory()` check, timestamps are `Option<Date>`,
 * and `info.size` is a `bigint`). Run it with `Effect.runSync` at a boundary;
 * failures surface on the wrapped `PlatformError` channel.
 *
 * **Example** (Read path file info)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { statSync } from "@beep/utils/FileSystem"
 *
 * const info = Effect.runSync(statSync("."))
 * console.log(info.type)
 * ```
 *
 * @effects Reads file metadata synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const statSync = (path: string): Effect.Effect<FileSystem.File.Info, PlatformError.PlatformError> =>
  withNfs("statSync", path, (nfs) => toFileInfo(nfs.statSync(path)));

/**
 * Reads metadata for a filesystem entry without following its final symbolic link.
 *
 * **Example** (Classify a directory entry)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { lstatSync } from "@beep/utils/FileSystem"
 *
 * const kind = lstatSync(".").pipe(Effect.map((info) => info.type), Effect.runSync)
 * console.log(kind) // "Directory"
 * ```
 *
 * @effects Reads file metadata synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const lstatSync = (path: string): Effect.Effect<FileSystem.File.Info, PlatformError.PlatformError> =>
  withNfs("lstatSync", path, (nfs) => toFileInfo(nfs.lstatSync(path)));

/**
 * Reads the target recorded in a symbolic link as written, including relative targets.
 *
 * **Example** (Read the recorded link target)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readlinkSync } from "@beep/utils/FileSystem"
 *
 * const showTarget = readlinkSync("current").pipe(Effect.map((target) => `current points to ${target}`))
 * console.log(showTarget)
 * ```
 *
 * @effects Reads a link synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const readlinkSync = (path: string): Effect.Effect<string, PlatformError.PlatformError> =>
  withNfs("readlinkSync", path, (nfs) => nfs.readlinkSync(path));

/**
 * Reads a file as bytes without applying a text encoding.
 *
 * **Example** (Decode UTF-8 from the bytes)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readFileSync } from "@beep/utils/FileSystem"
 *
 * const contents = readFileSync("NOTICE").pipe(Effect.map((bytes) => new TextDecoder().decode(bytes)))
 * console.log(contents)
 * ```
 *
 * @effects Reads a file synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const readFileSync = (path: string): Effect.Effect<Uint8Array, PlatformError.PlatformError> =>
  withNfs("readFileSync", path, (nfs) => nfs.readFileSync(path));

/**
 * Overwrites a file or creates it with the supplied bytes or UTF-8 text.
 *
 * **Example** (Build a byte write)
 *
 * ```ts
 * import { writeFileSync } from "@beep/utils/FileSystem"
 *
 * const write = writeFileSync("marker.bin", Uint8Array.of(0, 255))
 * console.log(write)
 * ```
 *
 * @effects Writes a file synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const writeFileSync: {
  (data: string | Uint8Array): (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (path: string, data: string | Uint8Array): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  2,
  (path: string, data: string | Uint8Array): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("writeFileSync", path, (nfs) => nfs.writeFileSync(path, data))
);

/**
 * Creates a directory, optionally including missing parent directories.
 *
 * **Example** (Build a recursive directory creation)
 *
 * ```ts
 * import { mkdirSync } from "@beep/utils/FileSystem"
 *
 * const makeOutput = mkdirSync("reports/today", true)
 * console.log(makeOutput)
 * ```
 *
 * @effects Creates directories synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const mkdirSync: {
  (recursive: boolean): (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (path: string, recursive: boolean): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  2,
  (path: string, recursive: boolean): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("mkdirSync", path, (nfs) => {
      nfs.mkdirSync(path, { recursive });
    })
);

/**
 * Creates a symbolic link at `path` that records `target` unchanged.
 *
 * **Example** (Build a relative link)
 *
 * ```ts
 * import { symlinkSync } from "@beep/utils/FileSystem"
 *
 * const link = symlinkSync("reports/latest", "today")
 * console.log(link)
 * ```
 *
 * @effects Creates a link synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const symlinkSync: {
  (target: string): (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  (path: string, target: string): Effect.Effect<void, PlatformError.PlatformError>;
} = dual(
  2,
  (path: string, target: string): Effect.Effect<void, PlatformError.PlatformError> =>
    withNfs("symlinkSync", path, (nfs) => nfs.symlinkSync(target, path))
);

/**
 * Creates a private directory whose name is the full path prefix followed by a random suffix.
 *
 * **Example** (Build a temporary directory acquisition)
 *
 * ```ts
 * import { mkdtempSync } from "@beep/utils/FileSystem"
 *
 * const acquire = mkdtempSync("/tmp/artifact-")
 * console.log(acquire)
 * ```
 *
 * @effects Creates a directory synchronously when the returned effect is run.
 * @category combinators
 * @since 0.0.0
 */
export const mkdtempSync = (prefix: string): Effect.Effect<string, PlatformError.PlatformError> =>
  withNfs("mkdtempSync", prefix, (nfs) => nfs.mkdtempSync(prefix));

/**
 * Returns the absolute, symlink-resolved path of an existing filesystem entry.
 *
 * **Example** (Read the canonical working directory)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { realpathSync } from "@beep/utils/FileSystem"
 *
 * const cwd = realpathSync(".").pipe(Effect.runSync)
 * console.log(cwd)
 * ```
 *
 * @effects Resolves filesystem paths synchronously when the returned effect is run.
 * @category getters
 * @since 0.0.0
 */
export const realpathSync = (path: string): Effect.Effect<string, PlatformError.PlatformError> =>
  withNfs("realpathSync", path, (nfs) => nfs.realpathSync(path));

/**
 * Creates a dual API helper that waits for the first file-system watch event
 * in `directory` whose basename matches `name`.
 *
 * **Details**
 *
 * The returned function subscribes to `FileSystem.watch(directory)`, filters
 * events by exact file name, and resolves with the first matching
 * `WatchEvent`. If the watch stream ends before a match is observed, the
 * effect succeeds with `Option.none()`.
 *
 * Supports both call styles:
 * - Data-first: `waitForFile("/tmp", "done.txt")`
 * - Data-last: `pipe("/tmp", waitForFile("done.txt"))`
 *
 * **Example** (Wait for ready file)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { makeWaitForFile } from "@beep/utils/FileSystem"
 *
 * const program = Effect.gen(function* () {
 *   const waitForFile = yield* makeWaitForFile
 *   return yield* waitForFile("/tmp", "ready.txt")
 * })
 *
 * console.log(program)
 * ```
 *
 * @effects Requires FileSystem and Path services, subscribes to a file-system
 * watch stream, and resolves when the requested basename is observed.
 * @category utilities
 * @since 0.0.0
 */
export const makeWaitForFile = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const waitForFile = (directory: string, name: string) =>
    pipe(
      fs.watch(directory),
      Stream.filter((e) => path.basename(e.path) === name),
      Stream.runHead
    );

  const fn: {
    (directory: string, name: string): ReturnType<typeof waitForFile>;
    (name: string): (directory: string) => ReturnType<typeof waitForFile>;
  } = dual(2, waitForFile);

  return fn;
});
