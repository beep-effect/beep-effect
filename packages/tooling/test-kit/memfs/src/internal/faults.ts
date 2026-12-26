import { $MemfsId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Order from "effect/Order";
import * as PathFilter from "effect/PathFilter";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import type * as PlatformError from "effect/PlatformError";
import type {
  MemoryFileSystemFaults,
  MemoryFileSystemFaultsFactory,
  MemoryFileSystemTransientFault,
} from "../MemoryFileSystem.ts";

const $I = $MemfsId.create("internal/faults");

/**
 * **Example** (Inspect an unknown fault key)
 *
 * ```ts
 * import { UnknownFaultKeyError } from "@beep/memfs/internal/faults";
 *
 * const error = UnknownFaultKeyError.make({ message: "Unknown fault key: readFileSting" });
 * console.log(error.message); // Unknown fault key: readFileSting
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class UnknownFaultKeyError extends S.TaggedError<UnknownFaultKeyError, { readonly brand: unique symbol }>(
  $I`UnknownFaultKeyError`
)(
  "UnknownFaultKeyError",
  {
    message: S.String.pipe(
      $I.annoteKey("UnknownFaultKeyError.message", { description: "The unknown fault keys and available members." })
    ),
  },
  $I.annoteError<UnknownFaultKeyError>("UnknownFaultKeyError", {
    description: "A fault key does not name a function-valued member.",
  })
) {}

/**
 * Rejects a fault key that does not name a function-valued member of `target`.
 *
 * **Details**
 *
 * Throws an `UnknownFaultKeyError` naming each fault key that is not a
 * function-valued member of `target`. A misspelled key would otherwise be
 * ignored silently and the test would pass without its fault ever firing — a
 * wiring bug, surfaced at construction like `failTimes`' invalid counts.
 *
 * **Example** (Validate a registered read fault)
 *
 * ```ts
 * import { assertKnownFaultKeys } from "@beep/memfs/internal/faults";
 * import * as Effect from "effect/Effect";
 *
 * const target = { readFile: () => Effect.succeed(new Uint8Array()) };
 * const faults = { readFile: () => undefined };
 * assertKnownFaultKeys(faults, target, "test faults");
 * console.log("Fault keys accepted"); // Fault keys accepted
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const assertKnownFaultKeys: {
  (target: object, subject: string): (faults: object) => void;
  (faults: object, target: object, subject: string): void;
} = dual(3, (faults: object, target: object, subject: string): void => {
  const members = HashSet.fromIterable(
    A.filter(R.keys(target), (key) => P.hasProperty(target, key) && P.isFunction(target[key]))
  );
  const unknown = A.filter(R.keys(faults), (key) => !HashSet.has(members, key));
  if (unknown.length > 0) {
    throw UnknownFaultKeyError.make({
      message: `${subject}: unknown fault key(s) ${pipe(
        unknown,
        A.map((key) => `"${key}"`),
        A.join(", ")
      )}; expected one of ${pipe(A.sort(members, Order.String), A.join(", "))}`,
    });
  }
});

const replayableGlobInput = (input: PathFilter.Input): PathFilter.Input =>
  P.isString(input) || PathFilter.isPathFilter(input) ? input : A.fromIterable(input);

const wrapFaultyWith = (
  base: FileSystem.FileSystem,
  registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory,
  globOf: (base: FileSystem.FileSystem, core: FileSystem.FileSystem) => FileSystem.FileSystem["glob"]
): FileSystem.FileSystem => {
  const faults = { ...(P.isFunction(registration) ? registration(base) : registration) };
  assertKnownFaultKeys(faults, base, "MemoryFileSystem faults");
  const intercept: {
    <Args extends ReadonlyArray<unknown>, Value, Requirements>(
      target: (...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>,
      fault:
        | ((...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements> | undefined)
        | MemoryFileSystemTransientFault
        | undefined
    ): (...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>;
    <Args extends ReadonlyArray<unknown>, Value, Requirements>(
      fault:
        | ((...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements> | undefined)
        | MemoryFileSystemTransientFault
        | undefined
    ): (
      target: (...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>
    ) => (...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>;
  } = dual(
    2,
    <Args extends ReadonlyArray<unknown>, Value, Requirements>(
      target: (...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>,
      fault:
        | ((...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements> | undefined)
        | MemoryFileSystemTransientFault
        | undefined
    ): ((...args: Args) => Effect.Effect<Value, PlatformError.PlatformError, Requirements>) => {
      if (fault === undefined) return target;
      let remaining = P.isFunction(fault) ? 0 : fault.times;
      return (...args) => {
        let delegated: Effect.Effect<Value, PlatformError.PlatformError, Requirements> | undefined;
        const delegate = () => (delegated ??= target(...args));
        return Effect.suspend(() => {
          if (P.isFunction(fault)) return fault(...args) ?? delegate();
          if (remaining <= 0) return delegate();
          remaining -= 1;
          return Effect.fail(fault.error);
        });
      };
    }
  );
  const interceptLazy: {
    <Args extends ReadonlyArray<unknown>, Value>(
      target: (...args: Args) => Value,
      fault: ((...args: Args) => Value | undefined) | undefined
    ): (...args: Args) => Value;
    <Args extends ReadonlyArray<unknown>, Value>(
      fault: ((...args: Args) => Value | undefined) | undefined
    ): (target: (...args: Args) => Value) => (...args: Args) => Value;
  } = dual(
    2,
    <Args extends ReadonlyArray<unknown>, Value>(
      target: (...args: Args) => Value,
      fault: ((...args: Args) => Value | undefined) | undefined
    ): ((...args: Args) => Value) => (fault === undefined ? target : (...args) => fault(...args) ?? target(...args))
  );
  const {
    exists: _exists,
    glob: _glob,
    readFileString: _readFileString,
    sink: _sink,
    stream: _stream,
    writeFileString: _writeFileString,
    ...primitives
  } = base;
  const core = FileSystem.make({
    ...primitives,
    access: intercept(base.access, faults.access),
    chmod: intercept(base.chmod, faults.chmod),
    chown: intercept(base.chown, faults.chown),
    copy: intercept(base.copy, faults.copy),
    copyFile: intercept(base.copyFile, faults.copyFile),
    link: intercept(base.link, faults.link),
    lstat: intercept(base.lstat, faults.lstat),
    makeDirectory: intercept(base.makeDirectory, faults.makeDirectory),
    makeTempDirectory: intercept(base.makeTempDirectory, faults.makeTempDirectory),
    makeTempDirectoryScoped: intercept(base.makeTempDirectoryScoped, faults.makeTempDirectoryScoped),
    makeTempFile: intercept(base.makeTempFile, faults.makeTempFile),
    makeTempFileScoped: intercept(base.makeTempFileScoped, faults.makeTempFileScoped),
    open: intercept(base.open, faults.open),
    readDirectory: intercept(base.readDirectory, faults.readDirectory),
    readDirectoryEntries: intercept(base.readDirectoryEntries, faults.readDirectoryEntries),
    readFile: intercept(base.readFile, faults.readFile),
    readLink: intercept(base.readLink, faults.readLink),
    realPath: intercept(base.realPath, faults.realPath),
    remove: intercept(base.remove, faults.remove),
    rename: intercept(base.rename, faults.rename),
    stat: intercept(base.stat, faults.stat),
    symlink: intercept(base.symlink, faults.symlink),
    truncate: intercept(base.truncate, faults.truncate),
    utimes: intercept(base.utimes, faults.utimes),
    watch: interceptLazy(base.watch, faults.watch),
    writeFile: intercept(base.writeFile, faults.writeFile),
  });
  const interceptedGlob = intercept(globOf(base, core), faults.glob);
  return {
    ...core,
    exists: intercept(core.exists, faults.exists),
    glob: (input, options) => interceptedGlob(replayableGlobInput(input), options),
    readFileString: intercept(core.readFileString, faults.readFileString),
    sink: interceptLazy(core.sink, faults.sink),
    stream: interceptLazy(core.stream, faults.stream),
    writeFileString: intercept(core.writeFileString, faults.writeFileString),
  };
};

/**
 * Wraps a filesystem with fault handlers that delegate to the base when they
 * return `undefined`.
 *
 * **Details**
 *
 * Registration factories receive the base filesystem. Unknown fault keys
 * fail at construction. Transient failure counts are armed once per wrapper
 * and consumed when effects execute. Stream and sink handlers are consulted
 * at call time. Each call builds its delegated effect at most once, when a run
 * first delegates. A one-shot `glob` input is copied into an array once per
 * call, so a handler that forwards it and every rerun of the effect see the
 * same patterns. Derived filesystem
 * members are rebuilt from intercepted core methods, so faults propagate to
 * the operations that depend on them.
 *
 * **Gotchas**
 *
 * The derived members (`exists`, `readFileString`, `writeFileString`,
 * `stream`, `sink`) are dropped from the base before `FileSystem.make`
 * re-derives them, so a fault on `readFile` or `open` reaches them as an
 * OS-level failure would. `glob` is the exception: the base keeps its own
 * implementation, so the base `glob` is intercepted instead. Use
 * {@link wrapFaultyDerivingGlob} to rebuild `glob` from the intercepted
 * `readDirectoryEntries`, `stat` and `readLink`.
 *
 * **Example** (Construct a filesystem with a delegated read)
 *
 * ```ts
 * import { wrapFaulty } from "@beep/memfs/internal/faults";
 * import * as Effect from "effect/Effect";
 * import * as FileSystem from "effect/FileSystem";
 *
 * const fs = wrapFaulty(FileSystem.makeNoop({}), { readFile: () => undefined });
 * console.log(Effect.isEffect(fs.readFile("/missing"))); // true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const wrapFaulty: {
  (
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): (base: FileSystem.FileSystem) => FileSystem.FileSystem;
  (
    base: FileSystem.FileSystem,
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): FileSystem.FileSystem;
} = dual(
  2,
  (
    base: FileSystem.FileSystem,
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): FileSystem.FileSystem => wrapFaultyWith(base, registration, (wrapped) => wrapped.glob)
);

/**
 * Wraps a filesystem with fault handlers and rebuilds `glob` from the
 * intercepted directory primitives.
 *
 * **Details**
 *
 * Behaves as {@link wrapFaulty}, except that `glob` is the walker
 * `FileSystem.make` derives from the intercepted `readDirectoryEntries`,
 * `stat` and `readLink`, so a fault on those reaches a glob walk. The
 * in-memory engine's own `glob` is that derived walker, so nothing of the
 * base is lost.
 *
 * **Example** (Fail a glob walk through a directory-read fault)
 *
 * ```ts
 * import { wrapFaultyDerivingGlob } from "@beep/memfs/internal/faults";
 * import * as Effect from "effect/Effect";
 * import * as FileSystem from "effect/FileSystem";
 *
 * const fs = wrapFaultyDerivingGlob(FileSystem.makeNoop({}), { readDirectoryEntries: () => undefined });
 * console.log(Effect.isEffect(fs.glob("**\/*.ts"))); // true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const wrapFaultyDerivingGlob: {
  (
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): (base: FileSystem.FileSystem) => FileSystem.FileSystem;
  (
    base: FileSystem.FileSystem,
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): FileSystem.FileSystem;
} = dual(
  2,
  (
    base: FileSystem.FileSystem,
    registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory
  ): FileSystem.FileSystem => wrapFaultyWith(base, registration, (_wrapped, core) => core.glob)
);
