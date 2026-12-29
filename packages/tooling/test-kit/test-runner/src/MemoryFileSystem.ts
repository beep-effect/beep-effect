/**
 * The public surface over the vendored in-memory filesystem engine: the
 * public types and the `MemoryFileSystem` namespace class.
 *
 * **Details**
 *
 * The machinery lives in `internal/`: seeding, the inspection view, the
 * fault injection and errno, all extensions beyond the
 * vendored port of Effect-TS/effect PR #6573.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { nodeErrno } from "./internal/errno.ts";
import { wrapFaulty, wrapFaultyDerivingGlob } from "./internal/faults.ts";
import { runNode, syscallForMethod } from "./internal/ports.ts";
import {
  applyRoot,
  MemoryFileSystemSeedDirectory,
  MemoryFileSystemSeedFile,
  MemoryFileSystemSeedSymlink,
  seedWith,
} from "./internal/seed.ts";
import { makeVolumeService } from "./internal/view.ts";
import * as internal from "./internal/volume.ts";
import type { NodeErrno } from "./internal/errno.ts";
import type { MemoryFileSystemVolumeStat } from "./internal/ports.ts";
import type { MemoryFileSystemSeed } from "./internal/seed.ts";

export { MemoryFileSystemVolumeStat } from "./internal/ports.ts";
export {
  MemoryFileSystemSeed,
  MemoryFileSystemSeedDirectory,
  MemoryFileSystemSeedEntry,
  MemoryFileSystemSeedFile,
  MemoryFileSystemSeedSymlink,
} from "./internal/seed.ts";

/**
 * Reports an invalid failure count passed to `MemoryFileSystem.failTimes`.
 *
 * **Example** (Inspect an invalid count)
 *
 * ```ts
 * import { InvalidFaultCountError } from "@beep/test-runner/MemoryFileSystem";
 *
 * const error = InvalidFaultCountError.make({
 *   message: "failTimes: times must be a non-negative integer, got -1",
 * });
 * console.log(error.message); // failTimes: times must be a non-negative integer, got -1
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class InvalidFaultCountError extends S.TaggedError<InvalidFaultCountError, { readonly brand: unique symbol }>(
  "@beep/test-runner/MemoryFileSystem/InvalidFaultCountError"
)(
  "InvalidFaultCountError",
  {
    message: S.String.pipe(
      S.annotateKey({
        description: "The invalid failure count and its required range.",
      })
    ),
  },
  {
    description: "The failure count is not a non-negative integer.",
  }
) {}

/**
 * Synchronous, read-only inspection of one memory volume — the write-path
 * counterpart to seeding, for asserting on what a program actually wrote
 * without routing every assertion through an `Effect` read.
 *
 * **Details**
 *
 * Resolved from context via the {@link MemoryFileSystem.Volume} key, which
 * every memory layer publishes ({@link MemoryFileSystem.layer},
 * {@link MemoryFileSystem.layerWith}, a handle's `layer`), or obtained
 * value-level from {@link MemoryFileSystem.makeHandle}. Every read walks the volume's
 * live state at call time — never a copy taken at build — so a read after a
 * write observes the write.
 *
 * The view is **literal**: paths are normalized lexically (`//`, `.`, `..`)
 * but symbolic links are never followed — a symlink is present to `has`
 * yet has no content of its own, and reading *through* one is the `FileSystem`
 * API's job. Hard links surface once per directory entry, each path carrying
 * the same content. Returned byte arrays are defensive copies.
 *
 * Honest absence carries over: `text`/`bytes`
 * answer `undefined` for a path holding no regular file — `""` only ever
 * means a genuinely empty file.
 *
 * The engine pre-creates `/tmp` at build, so `has` answers `true` for
 * it even on an unseeded volume; `snapshot`/`paths` are unaffected (it is a
 * directory).
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export interface MemoryFileSystemVolume {
  /**
   * The raw contents of the regular file at `path`, or `undefined` when the
   * path is absent or not a regular file.
   */
  readonly bytes: (path: string) => Uint8Array | undefined;
  /**
   * Whether anything lives at `path` — a regular file, a directory, or a
   * symbolic link (the link itself; its target is not consulted).
   */
  readonly has: (path: string) => boolean;
  /**
   * Whether `path` holds a directory.
   *
   * **Details**
   *
   * Literal, like the rest of this view: a symbolic link pointing AT a
   * directory answers `false`, because the link itself is not one. This is a
   * deliberate divergence from `statSync(p).isDirectory()`, which resolves
   * the link first.
   */
  readonly isDirectory: (path: string) => boolean;
  /**
   * A literal `lstat` of `path`, or `undefined` when nothing lives there.
   *
   * **Details**
   *
   * Literal like the rest of this view: a symbolic link reports as
   * `"symlink"`, never as its target, and its `size` is the UTF-8 byte length
   * of the stored target. A file's `size` is its byte length; a directory's
   * is `0`. `mtimeMs` is the same clock {@link MemoryFileSystemVolume.mtime}
   * reads.
   */
  readonly lstat: (path: string) => MemoryFileSystemVolumeStat | undefined;
  /**
   * The modification time of the entry at `path` as epoch milliseconds, or
   * `undefined` when nothing lives there — the same clock `stat` reports
   * through `File.Info.mtime`.
   *
   * **Gotchas**
   *
   * Seeded entries take the volume's clock at seed time, so a seed alone
   * cannot express "this file is older than that one". Give an entry an
   * explicit time with {@link MemoryFileSystem.file}'s `mtime` option, or
   * change it afterwards through the `FileSystem` service's `utimes`.
   *
   * Distinguishing `undefined` from a real `0` matters: `0` is a legitimate
   * modification time (the epoch), and a signature built over mtimes must not
   * read an absent file as one modified in 1970.
   */
  readonly mtime: (path: string) => number | undefined;
  /**
   * The absolute paths of every regular file, sorted lexicographically —
   * exactly the key set of {@link MemoryFileSystemVolume.snapshot}.
   */
  readonly paths: () => ReadonlyArray<string>;
  /**
   * The entry names directly inside the directory at `path`, sorted
   * lexicographically, or `undefined` when the path is absent or holds
   * something other than a directory. `[]` means a genuinely empty
   * directory, never an absent one — the honest-absence contract carried
   * into the sync view.
   *
   * **Details**
   *
   * Names only, not paths, matching `readdir`. Symbolic links are listed by
   * their own name and never followed.
   */
  readonly readDirectory: (path: string) => ReadonlyArray<string> | undefined;
  /**
   * The stored target of the symbolic link at `path`, or `undefined` when the
   * path is absent or holds something else. The target is returned verbatim —
   * it may be relative, and it may dangle.
   *
   * **Details**
   *
   * Literal, like the rest of this view: this reports the link, it does not
   * resolve it.
   */
  readonly readLink: (path: string) => string | undefined;
  /**
   * Every regular file as absolute path → contents. Directories and symbolic
   * links do not appear; a file reached by several hard links appears once
   * per path.
   */
  readonly snapshot: () => Record<string, Uint8Array>;
  /**
   * The UTF-8 decoded contents of the regular file at `path`, or `undefined`
   * when the path is absent or not a regular file. `""` means an empty file,
   * never an absent one.
   */
  readonly text: (path: string) => string | undefined;
}

const isVolume = (u: unknown): u is MemoryFileSystemVolume => P.hasProperty(u, "snapshot") && P.hasProperty(u, "paths");

/**
 * The error a synchronous `node:fs` call throws: an `Error` carrying `code`,
 * `syscall` and — for a path-based syscall — `path`, with node's message
 * format (`"ENOENT: no such file or directory, open '/x'"`).
 *
 * **Details**
 *
 * `path` is absent for a descriptor-based syscall such as `read`, exactly as
 * on node's own error (reading a directory as a file is
 * `"EISDIR: illegal operation on a directory, read"`, no path).
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemErrnoError = NodeErrno;

/**
 * A filesystem, stable layer and synchronous view sharing one volume.
 *
 * **Example** (Inspect a seed)
 *
 * ```ts
 * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"
 * const handle = MemoryFileSystem.makeSync({ "/example": "hello" })
 * console.log(handle.volume.text("/example"))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class MemoryFileSystemHandle extends S.Opaque<MemoryFileSystemHandle, { readonly brand: unique symbol }>()(
  S.Struct({
    /** The `FileSystem` service over the volume. */
    fileSystem: S.declare((u): u is FileSystem.FileSystem => P.hasProperty(u, "~effect/FileSystem")).pipe(
      S.annotateKey({ description: "The FileSystem service over the volume." })
    ),
    /**
     * Provides `FileSystem` (this volume, faulted when `options.faults` was
     * given), {@link MemoryFileSystem.Volume} and `Path`; stable across
     * provides. Unlike {@link MemoryFileSystem.layer} it includes `Path`, for
     * Promise-style suites that never compose layers.
     */
    layer: S.declare((u): u is Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume | Path.Path> =>
      Layer.isLayer(u)
    ).pipe(
      S.annotateKey({
        description: "A stable layer providing FileSystem, the Volume view and Path.",
      })
    ),
    /** The synchronous inspection view of the same volume. */
    volume: S.declare((u): u is MemoryFileSystemVolume => isVolume(u)).pipe(
      S.annotateKey({ description: "The synchronous inspection view of the volume." })
    ),
  }).pipe(
    S.annotate({
      description: "One synchronously built memory volume with a stable layer and inspection view over it.",
    })
  )
) {}
const FaultsOption = S.declare(
  (u: unknown): u is MemoryFileSystemFaults | MemoryFileSystemFaultsFactory => P.isFunction(u) || P.isObject(u)
).pipe(
  S.annotate({
    description: "A fault registration map or a factory returning one.",
  })
);

/**
 * **Details**
 *
 * Constructors accept the plain {@link MemoryFileSystemOptionsInput} shape;
 * `MemoryFileSystemOptions.make` builds the validated value.
 *
 * **Example** (Build case-insensitive rooted options)
 *
 * ```ts
 * import { MemoryFileSystemOptions } from "@beep/test-runner/MemoryFileSystem";
 *
 * const options = MemoryFileSystemOptions.make({ caseSensitive: false, root: "/ws" });
 * console.log(options.root); // /ws
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class MemoryFileSystemOptions extends S.Opaque<MemoryFileSystemOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    /**
     * Whether path lookups are case-sensitive. Defaults to `true`; `false`
     * models a case-insensitive, case-PRESERVING volume such as default APFS.
     *
     * **Details**
     *
     * Semantics are taken from a real APFS volume: a lookup in any spelling finds the stored entry, and
     * listings, `paths()` and `snapshot()` keep the stored spelling. `realPath`
     * keeps the QUERIED spelling (only a link's target text supplies its own),
     * as the node adapter's `realPath` does. Renaming or `copyFile`-ing onto a
     * differently-cased existing entry keeps the destination's stored spelling,
     * while `copy` (unlink-then-create) takes the requested one; a case-only
     * rename rekeys the entry. Folding is `toLowerCase` per UTF-16 unit, so a
     * character whose case mapping changes length or is locale-specific (`İ`,
     * `ß`) does not fold as a regex `i` flag would, and names are not
     * Unicode-normalized (APFS treats NFC and NFD spellings as one name; this
     * volume does not).
     */
    caseSensitive: S.optionalKey(S.Boolean).pipe(
      S.annotateKey({
        description: "Whether path lookups are case-sensitive (default true).",
      })
    ),
    /**
     * Faults to inject into the built `FileSystem` — the same registration map
     * (or factory) {@link MemoryFileSystem.makeFaulty} takes. The seed is
     * written beneath the faults, and {@link MemoryFileSystem.Volume} inspects
     * the raw volume, so a test can inject a failure and still assert on what
     * actually landed.
     */
    faults: S.optionalKey(FaultsOption).pipe(
      S.annotateKey({
        description: "Faults injected into the built FileSystem service.",
      })
    ),
    /**
     * An absolute directory the seed is rooted at. Seed keys are then relative
     * to it, and the empty key `""` addresses the root itself. The root is
     * normalized lexically (`//`, `.`, `..`) and is always created, even for an
     * empty seed.
     *
     * **Details**
     *
     * The root is a join base, not a jail: a key is joined to it lexically, as
     * `path.posix.join` does, so `"../extra/a.ts"` under `root: "/ws/repo"`
     * lands at `/ws/extra/a.ts`. A relative root, or an
     * absolute seed key alongside a root,
     * is a typed `BadArgument` naming the offending value (`makeSync` throws
     * `EINVAL` with it in the path slot).
     */
    root: S.optionalKey(S.String).pipe(
      S.annotateKey({
        description: "The absolute directory the seed is rooted at.",
      })
    ),
  }).pipe(S.annotate({ description: "Options shared by every seeded constructor." }))
) {}

/**
 * The plain options object every seeded constructor accepts: the encoded side
 * of {@link MemoryFileSystemOptions}.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemOptionsInput = typeof MemoryFileSystemOptions.Encoded;

const engineOptions = (options: MemoryFileSystemOptionsInput | undefined): internal.EngineOptions =>
  internal.EngineOptions.make({ caseSensitive: options?.caseSensitive ?? true });

/**
 * The members of `FileSystem.FileSystem` that a fault handler can intercept:
 * every function-valued method, the `Stream`/`Sink`-returning trio (`stream`,
 * `sink`, `watch`) included. Only {@link MemoryFileSystem.failTimes} is
 * narrower — a transient fault substitutes a failing `Effect`, so it slots
 * into the `Effect`-returning methods alone.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemFaultMethod = {
  [Method in keyof FileSystem.FileSystem]: FileSystem.FileSystem[Method] extends (...args: never) => unknown
    ? Method
    : never;
}[keyof FileSystem.FileSystem];

/**
 * A fault handler for one `FileSystem` method. It receives the real call
 * arguments (path, mode, options…), so a fault can be path- or mode-specific.
 * Returning a value replaces the call — typically
 * `Effect.fail(PlatformError.systemError({...}))`, a `Stream`/`Sink` for the
 * `stream`/`sink`/`watch` members, though a canned success is equally valid;
 * returning `undefined` **declines**, delegating the call to the wrapped
 * filesystem. The return type is the method's own, so an injected failure is
 * constrained to the method's `PlatformError` channel — a bare `new Error`
 * does not typecheck. This delegate-by-default posture is the whole
 * difference from `FileSystem.layerNoop`, which denies unlisted methods.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemFaultHandler<Method extends MemoryFileSystemFaultMethod> = (
  ...args: Parameters<FileSystem.FileSystem[Method]>
) => ReturnType<FileSystem.FileSystem[Method]> | undefined;

/**
 * A transient fault built with {@link MemoryFileSystem.failTimes}: usable
 * anywhere a fault handler is, it fails a fixed number of calls with a given
 * `PlatformError` and then delegates forever after.
 *
 * **Details**
 *
 * The countdown state is **armed per volume build** — see
 * {@link MemoryFileSystem.failTimes} for exactly when a counter is shared and
 * when it is re-armed.
 *
 * **Example** (Build a fault that fails once)
 *
 * ```ts
 * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
 * import * as PlatformError from "effect/PlatformError";
 *
 * const fault = MemoryFileSystem.failTimes(
 *   1,
 *   PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method: "readFileString" })
 * );
 * console.log(fault.times); // 1
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class MemoryFileSystemTransientFault extends S.Opaque<
  MemoryFileSystemTransientFault,
  { readonly brand: unique symbol }
>()(
  S.TaggedStruct("MemoryFileSystemTransientFault", {
    /** The typed failure each of those calls fails with. */
    error: S.declare(PlatformError.isPlatformError).pipe(
      S.annotateKey({
        description: "The typed failure each failing call fails with.",
      })
    ),
    /** How many calls fail before the fault starts delegating. */
    times: S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
      S.annotateKey({
        description: "How many calls fail before the fault starts delegating.",
      })
    ),
  }).pipe(
    S.annotate({
      description: "A fault that fails a fixed number of calls, then delegates.",
    })
  )
) {}

/**
 * The fault registration map for {@link MemoryFileSystem.makeFaulty} and
 * {@link MemoryFileSystem.layerFaulty}: per intercepted method, either a
 * {@link MemoryFileSystemFaultHandler} or — on the `Effect`-returning methods
 * — a {@link MemoryFileSystemTransientFault}. Methods absent from the map are
 * never intercepted.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemFaults = {
  readonly [Method in MemoryFileSystemFaultMethod]?:
    | MemoryFileSystemFaultHandler<Method>
    | (Effect.Effect<never, PlatformError.PlatformError> extends ReturnType<FileSystem.FileSystem[Method]>
        ? MemoryFileSystemTransientFault
        : never);
};

/**
 * The factory form of {@link MemoryFileSystemFaults}: called with the
 * filesystem being wrapped, it returns the fault map. Accepted wherever a
 * fault map is.
 *
 * **Details**
 *
 * `base` is the UNFAULTED filesystem, so a handler can rewrite a call's
 * arguments and delegate — `stat: (path) => base.stat(fold(path))` — without
 * re-entering its own fault. A declining handler (`undefined`) still reaches
 * the same `base`. The factory runs once per volume build, so any
 * {@link MemoryFileSystem.failTimes} it creates is armed per build too.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type MemoryFileSystemFaultsFactory = (base: FileSystem.FileSystem) => MemoryFileSystemFaults;

const handleContext = ({
  fileSystem,
  volume,
}: Pick<MemoryFileSystemHandle, "fileSystem" | "volume">): Context.Context<
  FileSystem.FileSystem | MemoryFileSystemVolume
> => Context.make(FileSystem.FileSystem, fileSystem).pipe(Context.add(MemoryFileSystem.Volume, volume));

const buildHandle: {
  (
    seed: MemoryFileSystemSeed,
    options: MemoryFileSystemOptionsInput | undefined
  ): Effect.Effect<MemoryFileSystemHandle, PlatformError.PlatformError>;
  (
    options: MemoryFileSystemOptionsInput | undefined
  ): (seed: MemoryFileSystemSeed) => Effect.Effect<MemoryFileSystemHandle, PlatformError.PlatformError>;
} = dual(
  2,
  Effect.fn("MemoryFileSystem.buildHandle")(function* (
    seed: MemoryFileSystemSeed,
    options: MemoryFileSystemOptionsInput | undefined
  ) {
    const engine = yield* internal.makeInspectableWith(engineOptions(options));
    const raw = engine.fileSystem;
    yield* seedWith(raw, seed, options);
    const volume = makeVolumeService(engine);
    const fileSystem = options?.faults === undefined ? raw : wrapFaultyDerivingGlob(raw, options.faults);
    return MemoryFileSystemHandle.make({
      fileSystem,
      volume,
      layer: Layer.merge(Layer.succeedContext(handleContext({ fileSystem, volume })), Path.layer),
    });
  })
);

/**
 * An in-memory implementation of core Effect's `FileSystem` service: an
 * isolated virtual POSIX volume — files, directories, symlinks, hard links,
 * open descriptors, temporary resources, globbing, watching — behind the
 * standard `FileSystem.FileSystem` key.
 *
 * **Details**
 *
 * The founding contract is **honest absence**: reading, statting, or opening
 * (without a create flag) a path nothing seeded fails typed with a `NotFound`
 * `SystemError` — the volume never fabricates content for a path nothing
 * arranged.
 *
 * Behavioral notes shared by every constructor:
 *
 * - Each built filesystem is one isolated volume, and layer memoization is
 *   **per-build**: every `Effect.provide` of a layer value — even the same
 *   bound `const` — builds and re-seeds a fresh volume. Sharing one volume
 *   across several effects therefore requires one provide over one composed
 *   layer graph (compose with `Layer.provideMerge`, or a suite-boundary
 *   `layer(...)` block); within that one build, every consumer of the layer
 *   value sees the same volume, and `Layer.fresh` is how a consumer *inside*
 *   the same graph opts back out into its own volume. Across separate builds
 *   `Layer.fresh` has no role — separate provides already build separate
 *   volumes, so there is nothing to isolate.
 * - **Permission modes are metadata, never enforced.** Modes set by seeding,
 *   `chmod`, `makeDirectory` or `writeFile` are recorded faithfully and
 *   readable via `stat`, but no operation checks them: the volume models no
 *   process identity (no uid/gid/umask), so no read, write, traversal or
 *   removal ever fails `PermissionDenied` on its own. Likewise `access`
 *   checks existence only, deliberately ignoring its
 *   `readable`/`writable`/`ok` options. To exercise a permission-failure code
 *   path, inject the failure with `options.faults` on
 *   {@link MemoryFileSystem.layerWith} instead (or
 *   {@link MemoryFileSystem.layerFaulty} over any other filesystem).
 * - Relative paths resolve from the virtual root `/`: the `FileSystem`
 *   contract has no working-directory operation.
 * - Malformed input fails through the typed `PlatformError` channel, never as
 *   a defect; pathological directory depth fails typed at the engine's
 *   nesting bound.
 * - **Failures take the shape `@effect/platform-node` gives them.** Each
 *   failure the real platform would raise carries the errno node reports as
 *   `reason.cause.code` (`ENOENT`, `EINVAL`, `ENOTEMPTY`, …), and its
 *   `_tag` is derived from that code by the node adapter's own mapping:
 *   `ENOENT` → `NotFound`, `EACCES`/`EPERM` → `PermissionDenied`,
 *   `EEXIST` → `AlreadyExists`, `EBUSY` → `Busy`,
 *   `ENOTEMPTY` → `DirectoryNotEmpty`, `EISDIR`/`ENOTDIR`/`ELOOP` →
 *   `BadResource`, every other code → `Unknown`. So `readLink` on a regular
 *   file fails `Unknown` with `EINVAL`, and renaming onto a non-empty
 *   directory or removing one without `recursive` fails `DirectoryNotEmpty`
 *   with `ENOTEMPTY`; an empty directory is removed. Match on `_tag` and
 *   `cause.code` exactly as you would against the node adapter. Unlike node's `ErrnoException`, an Effect
 *   failure's `cause` carries only `code` (and `path` for a path operation):
 *   no `errno` number, no `syscall` and no `dest`, and `reason.syscall` is
 *   never set. Where Linux and macOS report different errnos the Linux
 *   one is modelled. Limits of
 *   the in-memory model itself (nesting depth, allocation) fail
 *   `BadResource` with no `cause`.
 *
 * **Example** (Read a package manifest from a seeded volume)
 *
 * ```ts
 * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
 * import * as Effect from "effect/Effect";
 * import * as FileSystem from "effect/FileSystem";
 *
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem;
 *   return yield* fs.readFileString("/repo/package.json");
 * });
 *
 * const SeededFs = MemoryFileSystem.layerWith({
 *   "/repo/package.json": `{ "name": "fixture" }`,
 *   "/repo/tools/build.sh": MemoryFileSystem.file("#!/bin/sh\n", { mode: 0o755 }),
 *   "/repo/.cache": MemoryFileSystem.directory(),
 *   "/repo/latest": MemoryFileSystem.symlink("/repo/package.json"),
 * });
 *
 * console.log(Effect.runSync(program.pipe(Effect.provide(SeededFs)))); // { "name": "fixture" }
 * ```
 *
 * @public
 * @category services
 * @since 0.0.0
 */
export class MemoryFileSystem {
  /**
   * Builds a `FileSystem` service backed by a fresh, empty in-memory volume.
   *
   * **Example** (Build an empty filesystem)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   *
   * const fs = Effect.runSync(MemoryFileSystem.make);
   * console.log(Effect.runSync(fs.exists("/missing.txt"))); // false
   * ```
   * @category constructors
   * @since 0.0.0
   */
  static readonly make: Effect.Effect<FileSystem.FileSystem> = internal.make;

  /**
   * Builds a `FileSystem` service backed by a fresh volume, optionally
   * pre-populated from `seed` and configured by `options`.
   *
   * **Details**
   *
   * Fails typed when the seed contradicts itself — for example a file seeded
   * at a path another entry needs as a directory, or a tagged entry carrying
   * an invalid mode. Everything absent from the seed stays absent: reads of
   * unseeded paths fail `NotFound`.
   *
   * With `options.faults`, the returned filesystem is the faulted one; the
   * seed is written beneath the faults, never through them. Each call arms its
   * own transient-fault counters.
   *
   * **Example** (Read seeded file contents)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   *
   * const program = Effect.flatMap(MemoryFileSystem.makeWith({ "/hello.txt": "hello" }), (fs) => fs.readFileString("/hello.txt"));
   * console.log(Effect.runSync(program)); // hello
   * ```
   *
   * @param seed - Absolute POSIX paths mapped to seed entries (relative keys
   *   when `options.root` is given). Defaults to an empty seed.
   * @param options - See {@link MemoryFileSystemOptions}.
   * @category constructors
   * @since 0.0.0
   */
  static readonly makeWith = (
    seed: MemoryFileSystemSeed = {},
    options?: MemoryFileSystemOptionsInput
  ): Effect.Effect<FileSystem.FileSystem, PlatformError.PlatformError> =>
    Effect.map(buildHandle(seed, options), (handle) => handle.fileSystem);

  /**
   * Wraps an existing `FileSystem` so that registered faults can intercept
   * calls, delegating everything else — and every declined call — to the
   * wrapped filesystem.
   *
   * **Details**
   *
   * The pure core of {@link MemoryFileSystem.layerFaulty}; see there for the
   * interception semantics. For a MEMORY volume with faults, pass
   * `options.faults` to {@link MemoryFileSystem.makeWith} or
   * {@link MemoryFileSystem.layerWith} instead. Reach for `makeFaulty` to
   * decorate any other filesystem value by hand. Each call arms its own
   * transient-fault counters.
   *
   * Fault keys are checked against the OWN enumerable function members of
   * `base` (an `UnknownFaultKeyError` names any other key). Every `FileSystem.make`-built
   * service — memfs, the node adapter — has them; a class instance whose
   * methods live on its prototype is rejected, so wrap such a value in
   * `FileSystem.make({ ... })` first.
   *
   * **Example** (Observe a delegated read)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   *
   * const handle = MemoryFileSystem.makeSync({ "/hello.txt": "hello" });
   * const reads: string[] = [];
   * const fs = MemoryFileSystem.makeFaulty(handle.fileSystem, {
   *   readFile: (path) => { reads.push(path); return undefined; },
   * });
   * Effect.runSync(fs.readFileString("/hello.txt"));
   * console.log(reads.join(", ")); // /hello.txt
   * ```
   *
   * @param base - The filesystem to wrap; any implementation works.
   * @param faults - The fault registration map, or a
   *   {@link MemoryFileSystemFaultsFactory} that builds it from the wrapped
   *   filesystem.
   * @category utilities
   * @since 0.0.0
   */
  static readonly makeFaulty: {
    (
      base: FileSystem.FileSystem,
      faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
    ): FileSystem.FileSystem;
    (
      faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
    ): (base: FileSystem.FileSystem) => FileSystem.FileSystem;
  } = dual(
    2,
    (
      base: FileSystem.FileSystem,
      faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
    ): FileSystem.FileSystem => wrapFaulty(base, faults)
  );

  /**
   * A layer that wraps whatever `FileSystem` is provided to it with fault
   * interception: only methods registered in `faults` are intercepted, and a
   * handler that declines (returns `undefined`) delegates to the wrapped
   * filesystem — delegate-by-default, the opposite of `layerNoop`'s
   * deny-by-default.
   *
   * **Details**
   *
   * `layerFaulty` decorates whatever `FileSystem` is provided to it — the
   * node adapter, a hand-built double — and so leaves `FileSystem` in `R`.
   * For a memory volume with faults, use
   * `MemoryFileSystem.layerWith(seed, { faults })`, which is self-contained
   * and also publishes {@link MemoryFileSystem.Volume} over the raw volume.
   *
   * Handlers receive the real call arguments, so a fault can key on the path
   * or mode of one specific call. Injected failures should be genuine
   * `PlatformError` values (`PlatformError.systemError` /
   * `PlatformError.badArgument`) — that is what every real `FileSystem`
   * implementation fails with, and tests asserting on the error channel
   * depend on it.
   *
   * Delegate-by-default also makes this the supported way to build a **spy**:
   * push the arguments somewhere, return `undefined`, and the recorded call
   * still actually happens — assertions can run against both the recording
   * and the volume's resulting state, and the double keeps working when the
   * code under test grows a new method call, where a deny-by-default stub
   * (`FileSystem.layerNoop`) only survives the exact calls its author
   * anticipated.
   *
   * Interception scope: every function-valued method
   * ({@link MemoryFileSystemFaultMethod}). Handlers on the Effect-returning
   * methods are consulted at each *execution* — a retried effect re-consults
   * its handler, which is what lets {@link MemoryFileSystem.failTimes} count
   * `Effect.retry` attempts; handlers on `stream`, `sink` and `watch` are
   * consulted when the method is called and return a replacement `Stream` or
   * `Sink`. The derived members (`exists` from `access`, `readFileString`
   * from `readFile`, `writeFileString` from `writeFile`, `stream` and `sink`
   * from `open`) are re-derived over the intercepted core methods, so a
   * fault on a core method propagates coherently into them — and each
   * derived member remains directly interceptable in its own right.
   *
   * A parameterized layer factory: bind the result to a `const`. Transient
   * counters ({@link MemoryFileSystem.failTimes}) are armed once per layer
   * build — consumers within one provided layer graph share them, and a
   * separate `Effect.provide` re-arms them.
   *
   * **Example** (Fail chmod calls when relocking files and directories)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   * import * as Layer from "effect/Layer";
   * import * as PlatformError from "effect/PlatformError";
   *
   * const Volume = MemoryFileSystem.layerWith({ "/repo/src/a.ts": "export {}\n" });
   *
   * // chmod fails only when relocking (0o555/0o444); the unlock pass (0o755)
   * // and every other method reach the real volume.
   * const Faulty = MemoryFileSystem.layerFaulty({
   *   chmod: (path, mode) =>
   *     mode === 0o555 || mode === 0o444
   *       ? Effect.fail(
   *           PlatformError.systemError({
   *             _tag: "PermissionDenied",
   *             module: "FileSystem",
   *             method: "chmod",
   *             pathOrDescriptor: path,
   *           }),
   *         )
   *       : undefined,
   * }).pipe(Layer.provide(Volume));
   * console.log(Layer.isLayer(Faulty)); // true
   * ```
   *
   * @param faults - The fault registration map, or a
   *   {@link MemoryFileSystemFaultsFactory} that builds it from the wrapped
   *   filesystem.
   * @category layers
   * @since 0.0.0
   */
  static readonly layerFaulty = (
    faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): Layer.Layer<FileSystem.FileSystem, never, FileSystem.FileSystem> =>
    Layer.effect(
      FileSystem.FileSystem,
      Effect.gen(function* () {
        const base = yield* FileSystem.FileSystem;
        return wrapFaulty(base, faults);
      })
    );

  /**
   * A transient fault: fails the first `times` intercepted calls with `error`,
   * then delegates to the wrapped filesystem forever after — the shape a
   * retry-policy test needs.
   *
   * **Gotchas**
   *
   * Usable as any value of the fault registration map. The countdown is
   * **armed per volume build**: each `makeFaulty` call — and each build of a
   * `layerFaulty` layer or `options.faults` build — starts a fresh counter from
   * `times`. Layer memoization is per-build, so consumers within one provided
   * layer graph share one counter, while a separate `Effect.provide` of the
   * same layer value re-arms it. In particular, a suite-boundary
   * `@effect/vitest` `layer(...)` memoizes ONE build for the whole suite, so a
   * transient fault declared there is consumed by whichever test runs first
   * and later tests silently see it exhausted — declare the fault in a
   * `Layer.fresh`-wrapped (or per-test-provided) layer instead.
   *
   * Transient faults slot into the `Effect`-returning methods only — the
   * substitute is a failing `Effect`, which cannot stand in for the
   * `Stream`/`Sink`-returning members (use a handler returning `Stream.fail`
   * there instead).
   *
   * Throws an `InvalidFaultCountError` at construction when `times` is negative or not an
   * integer — misuse is a wiring bug, matching `layerWith`'s posture on
   * contradictory seeds, never runtime input.
   *
   * **Example** (Fail the first two configuration reads)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Layer from "effect/Layer";
   * import * as PlatformError from "effect/PlatformError";
   *
   * const flaky = MemoryFileSystem.layerWith(
   *   { "/config.json": "{}" },
   *   {
   *     faults: {
   *       readFileString: MemoryFileSystem.failTimes(
   *         2,
   *         PlatformError.systemError({
   *           _tag: "Busy",
   *           module: "FileSystem",
   *           method: "readFileString",
   *           pathOrDescriptor: "/config.json",
   *         }),
   *       ),
   *     },
   *   },
   * );
   * console.log(Layer.isLayer(flaky)); // true
   * ```
   *
   * @param times - How many calls fail before delegation begins.
   * @param error - The typed failure each of those calls fails with.
   * @category utilities
   * @since 0.0.0
   */
  static readonly failTimes: {
    (times: number, error: PlatformError.PlatformError): MemoryFileSystemTransientFault;
    (error: PlatformError.PlatformError): (times: number) => MemoryFileSystemTransientFault;
  } = dual(2, (times: number, error: PlatformError.PlatformError): MemoryFileSystemTransientFault => {
    if (!Number.isInteger(times) || times < 0) {
      throw InvalidFaultCountError.make({
        message: `failTimes: times must be a non-negative integer, got ${String(times)}`,
      });
    }
    return MemoryFileSystemTransientFault.make({ times, error });
  });

  /**
   * A fault handler that fails its member as a DEFECT (`Effect.die`) rather
   * than a typed `PlatformError`.
   *
   * **Gotchas**
   *
   * The two are not interchangeable to the code under test. A caller's
   * defensive `Effect.catch` absorbs a typed failure and cannot absorb a
   * defect, so a suite that injects a typed fault passes while the real code
   * path dies. Core's `FileSystem.layerNoop` splits its unstubbed members
   * three ways: typed `NotFound` for most, silent success for `exists`
   * (`false`) and `remove`, and a defect for the five `make*` members
   * (`makeDirectory`, `makeTempDirectory`, `makeTempDirectoryScoped`,
   * `makeTempFile`, `makeTempFileScoped`). `failTimes` or an
   * `Effect.fail` handler models the first arm, a handler returning
   * `Effect.succeed(...)` models the second, and `die` models the third.
   *
   * Usable on any `Effect`-returning member; it is not assignable to the lazy
   * members, whose handlers return their own type: `Stream.die` for `stream`
   * and `watch`, `Sink.die` for `sink`.
   *
   * **Example** (Inject a defect into directory creation)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Layer from "effect/Layer";
   *
   * const layer = MemoryFileSystem.layerWith(undefined, {
   *   faults: { makeDirectory: MemoryFileSystem.die(new Error("makeDirectory is not stubbed")) },
   * });
   * console.log(Layer.isLayer(layer)); // true
   * ```
   *
   * @param defect - The defect every intercepted call dies with.
   * @category utilities
   * @since 0.0.0
   */
  static readonly die =
    (defect: unknown): (() => Effect.Effect<never>) =>
    () =>
      Effect.die(defect);

  /**
   * A seed entry for a file, optionally carrying its initial permission mode.
   *
   * **Details**
   *
   * `MemoryFileSystem.file(content)` is equivalent to seeding `content`
   * directly; the tagged form exists for the `mode` option. Modes are
   * recorded and readable via `stat`, never enforced (see the class notes).
   *
   * **Gotchas**
   *
   * The entry is built unchecked, as a seed literal is: an invalid mode or
   * time reaches the volume and fails there, typed, as the same entry spelled
   * by hand does.
   *
   * **Example** (Inspect an explicit file mode)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   *
   * const entry = MemoryFileSystem.file("hello", { mode: 0o755 });
   * console.log(entry.mode); // 493
   * ```
   *
   * @param content - File contents; strings are UTF-8 encoded.
   * @param options - `mode`: initial permission bits (default `0o644`).
   * @category constructors
   * @since 0.0.0
   */
  static readonly file: {
    (
      content: string | Uint8Array,
      options?: { readonly mode?: number | undefined; readonly mtime?: number | undefined }
    ): MemoryFileSystemSeedFile;
    (options?: {
      readonly mode?: number | undefined;
      readonly mtime?: number | undefined;
    }): (content: string | Uint8Array) => MemoryFileSystemSeedFile;
  } = dual(
    (args) => P.isString(args[0]) || P.isUint8Array(args[0]),
    (
      content: string | Uint8Array,
      options?: { readonly mode?: number | undefined; readonly mtime?: number | undefined }
    ): MemoryFileSystemSeedFile =>
      MemoryFileSystemSeedFile.make(
        {
          content,
          ...(options?.mode === undefined ? {} : { mode: options.mode }),
          ...(options?.mtime === undefined ? {} : { mtime: options.mtime }),
        },
        { disableChecks: true }
      )
  );

  /**
   * A seed entry for a directory — the way a seed expresses an *empty*
   * directory, or one with an initial permission mode.
   *
   * **Details**
   *
   * The mode also applies when the directory already exists at seeding time
   * (for example, created implicitly as an earlier entry's parent). Modes are
   * recorded and readable via `stat`, never enforced (see the class notes).
   *
   * **Example** (Seed an empty directory)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   *
   * const handle = MemoryFileSystem.makeSync({ "/empty": MemoryFileSystem.directory() });
   * console.log(handle.volume.isDirectory("/empty")); // true
   * ```
   *
   * @param options - `mode`: initial permission bits (default `0o755`).
   * @category constructors
   * @since 0.0.0
   */
  static readonly directory = (options?: { readonly mode?: number | undefined }): MemoryFileSystemSeedDirectory =>
    MemoryFileSystemSeedDirectory.make(options?.mode === undefined ? {} : { mode: options.mode }, {
      disableChecks: true,
    });

  /**
   * A seed entry for a symbolic link to `target`.
   *
   * **Details**
   *
   * The target is stored verbatim and resolved lazily on traversal, exactly
   * like `fs.symlink` — it may point at a path seeded later, or dangle.
   *
   * **Example** (Inspect a stored link target)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   *
   * const handle = MemoryFileSystem.makeSync({ "/link": MemoryFileSystem.symlink("/missing") });
   * console.log(handle.volume.readLink("/link")); // /missing
   * ```
   *
   * @param target - The link target path.
   * @category constructors
   * @since 0.0.0
   */
  static readonly symlink = (target: string): MemoryFileSystemSeedSymlink =>
    MemoryFileSystemSeedSymlink.make({ target });

  /**
   * Provides `FileSystem.FileSystem` backed by a fresh, empty volume, and
   * {@link MemoryFileSystem.Volume} inspecting it.
   *
   * **Details**
   *
   * Layer memoization is per-build: consumers within one provided layer graph
   * share one volume; each separate `Effect.provide` builds a new one. The
   * extra `Volume` service is harmless where only `FileSystem` is needed — a
   * layer providing more is assignable to `Layer<FileSystem.FileSystem>`.
   *
   * **Example** (Inspect an empty volume from context)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   *
   * const program = Effect.gen(function* () {
   *   const volume = yield* MemoryFileSystem.Volume;
   *   return volume.has("/tmp");
   * }).pipe(Effect.provide(MemoryFileSystem.layer));
   * console.log(Effect.runSync(program)); // true
   * ```
   * @category layers
   * @since 0.0.0
   */
  static readonly layer: Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume> = Layer.effectContext(
    buildHandle({}, undefined).pipe(Effect.orDie, Effect.map(handleContext))
  );

  /**
   * Provides `FileSystem.FileSystem` backed by a fresh volume pre-populated
   * from `seed`.
   *
   * **Gotchas**
   *
   * A parameterized layer factory mints a fresh reference per call — bind the
   * result to a `const` and reuse it rather than calling `layerWith(...)` at
   * each composition site.
   *
   * Layer memoization is **per-build**, not per-value: each separate
   * `Effect.provide` of the bound `const` builds — and re-seeds — its own
   * volume, so a write in one provide is invisible to the next. To share one
   * volume across several effects, run them under a single provide of one
   * composed layer graph; within that build every consumer of the `const`
   * sees the same volume (and `Layer.fresh` is how a consumer inside that
   * graph opts back out into its own).
   *
   * A contradictory seed is a test-wiring bug and **dies** with the
   * underlying typed error as its cause; use
   * {@link MemoryFileSystem.makeWith} to handle seeding failures in the error
   * channel instead.
   *
   * **Example** (Compare shared writes with separately reseeded volumes)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   * import * as FileSystem from "effect/FileSystem";
   *
   * const Volume = MemoryFileSystem.layerWith({ "/a.txt": "seed" });
   *
   * const write = Effect.gen(function* () {
   *   const fs = yield* FileSystem.FileSystem;
   *   yield* fs.writeFileString("/a.txt", "written");
   * });
   * const read = Effect.gen(function* () {
   *   const fs = yield* FileSystem.FileSystem;
   *   return yield* fs.readFileString("/a.txt");
   * });
   *
   * // ONE provide, one build, one volume — reads back "written".
   * const shared = Effect.provide(Effect.andThen(write, read), Volume);
   *
   * // TWO provides are two builds: the second is re-seeded — reads back "seed".
   * const reseeded = Effect.andThen(Effect.provide(write, Volume), Effect.provide(read, Volume));
   * console.log(Effect.runSync(shared)); // written
   * console.log(Effect.runSync(reseeded)); // seed
   * ```
   *
   * @param seed - Absolute POSIX paths mapped to seed entries (relative keys
   *   when `options.root` is given).
   * @param options - See {@link MemoryFileSystemOptions}.
   * @category layers
   * @since 0.0.0
   */
  static readonly layerWith = (
    seed: MemoryFileSystemSeed = {},
    options?: MemoryFileSystemOptionsInput
  ): Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume> =>
    buildHandle(seed, options).pipe(Effect.orDie, Effect.map(handleContext), Layer.effectContext);

  /**
   * The context key for {@link MemoryFileSystemVolume}, mirroring the shape
   * of `FileSystem.FileSystem` itself (the interface is both identifier and
   * shape).
   *
   * **Details**
   *
   * Published by every memory layer — {@link MemoryFileSystem.layer},
   * {@link MemoryFileSystem.layerWith} and a handle's `layer` — beside the
   * `FileSystem` it inspects; under `options.faults` it inspects the raw
   * volume beneath the faults. Resolve it in a test with
   * `yield* MemoryFileSystem.Volume`.
   *
   * **Example** (Resolve the inspection service)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   *
   * const program = Effect.gen(function* () {
   *   const volume = yield* MemoryFileSystem.Volume;
   *   return volume.text("/hello.txt");
   * }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/hello.txt": "hello" })));
   * console.log(Effect.runSync(program)); // hello
   * ```
   * @category services
   * @since 0.0.0
   */
  static readonly Volume: Context.Service<MemoryFileSystemVolume, MemoryFileSystemVolume> = Context.Service(
    "@beep/test-runner/MemoryFileSystem/MemoryFileSystemVolume"
  );

  /**
   * Builds a volume synchronously and returns every view over it as a
   * {@link MemoryFileSystemHandle}.
   *
   * **Gotchas**
   *
   * For suites that construct their volume at `describe` scope and never
   * touch `Effect`. Throws synchronously — a node-shaped error carrying
   * `code`, `syscall` and `path` — when the seed contradicts itself or the
   * `root` is invalid (`EINVAL`).
   *
   * The root and seed keys are checked before anything is built, ahead of the
   * same check inside the build, so the thrown `EINVAL` names the offending
   * key in its `path` and message: the build's own failure is a typed
   * `BadArgument` that carries no path and would surface as `seed ''`.
   *
   * The handle reads the real clock, so writes do not follow `TestClock`.
   *
   * **Example** (Write and inspect one synchronous handle)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   *
   * const handle = MemoryFileSystem.makeSync({ "hello.txt": "hello" }, { root: "/repo" });
   *
   * console.log(handle.volume.text("/repo/hello.txt")); // hello
   * ```
   *
   * @param seed - Seed entries; relative keys when `options.root` is given.
   * @param options - See {@link MemoryFileSystemOptions}.
   * @category constructors
   * @since 0.0.0
   */
  static readonly makeSync = (
    seed: MemoryFileSystemSeed = {},
    options?: MemoryFileSystemOptionsInput
  ): MemoryFileSystemHandle => {
    const applied = applyRoot(seed, options?.root);
    if (applied._tag === "Failure") throw nodeErrno("EINVAL", "seed", applied.failure.subject);
    return runNode(buildHandle(seed, options), (error) => ({
      syscall: syscallForMethod(error.reason.method),
      path: "pathOrDescriptor" in error.reason ? String(error.reason.pathOrDescriptor) : "",
    }));
  };

  /**
   * Builds a volume and returns every view over it as a
   * {@link MemoryFileSystemHandle}.
   *
   * **Details**
   *
   * The `Effect` twin of {@link MemoryFileSystem.makeSync}. Reach for it when
   * assertions run AFTER the effect under test: the layer forms build (and
   * re-seed) a fresh volume per provide, so a post-run assertion would read a
   * different volume than the code under test wrote to. Provide
   * `handle.layer` — fixed to this volume, stable across provides — and assert
   * on `handle.volume`.
   *
   * The inspection view remains available when a fault is injected.
   *
   * **Example** (Inspect writes after providing the handle layer)
   *
   * ```ts
   * import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
   * import * as Effect from "effect/Effect";
   * import * as FileSystem from "effect/FileSystem";
   *
   * const program = Effect.gen(function* () {
   *   const handle = yield* MemoryFileSystem.makeHandle();
   *   const write = Effect.gen(function* () {
   *     const fs = yield* FileSystem.FileSystem;
   *     yield* fs.writeFileString("/hello.txt", "hello");
   *   });
   *   yield* Effect.provide(write, handle.layer);
   *   return handle.volume.text("/hello.txt");
   * });
   * console.log(Effect.runSync(program)); // hello
   * ```
   *
   * @param seed - Seed entries; relative keys when `options.root` is given.
   *   Defaults to an empty seed.
   * @param options - See {@link MemoryFileSystemOptions}.
   * @category constructors
   * @since 0.0.0
   */
  static readonly makeHandle = (
    seed: MemoryFileSystemSeed = {},
    options?: MemoryFileSystemOptionsInput
  ): Effect.Effect<MemoryFileSystemHandle, PlatformError.PlatformError> => buildHandle(seed, options);
}
