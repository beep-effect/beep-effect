import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { fallbackErrnoForTag, nodeErrno } from "./errno.ts";
import type * as PlatformError from "effect/PlatformError";
/**
 * Recognizes the literal entry kinds reported by the volume inspection view.
 *
 * **Example** (Recognize a symbolic link kind)
 *
 * ```ts
 * import { StatKind } from "@beep/test-runner/internal/ports";
 *
 * console.log(StatKind.make("symlink") === "symlink") // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const StatKind = S.Literals(["file", "directory", "symlink"]).pipe(
  S.annotate({ description: "The literal volume entry kinds." })
);
/**
 * The literal kind of a file, directory, or symbolic link in the volume.
 *
 * @category type-level
 * @since 0.0.0
 */
export type StatKind = typeof StatKind.Type;

/**
 * The answer of `MemoryFileSystemVolume.lstat`: the literal kind, modification
 * time and size of one volume entry.
 *
 * **Example** (Construct literal file metadata)
 *
 * ```ts
 * import { MemoryFileSystemVolumeStat } from "@beep/test-runner/MemoryFileSystem";
 *
 * const stat = MemoryFileSystemVolumeStat.make({ kind: "file", mtimeMs: 0, size: 3 });
 * console.log(stat.size); // 3
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class MemoryFileSystemVolumeStat extends S.Opaque<
  MemoryFileSystemVolumeStat,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    /** What lives at the path — a link is `"symlink"`, never its target's kind. */
    kind: StatKind.pipe(S.annotateKey({ description: "The literal entry kind." })),
    /** The entry's modification time as epoch milliseconds. */
    mtimeMs: S.Finite.pipe(
      S.annotateKey({
        description: "The epoch-millisecond modification time.",
      })
    ),
    /** File byte length, symlink target UTF-8 byte length, or `0` for a directory. */
    size: S.Finite.pipe(S.annotateKey({ description: "The entry byte length." })),
  }).pipe(
    S.annotate({
      description: "The upstream MemoryFileSystemVolumeStat plain-object payload.",
    })
  )
) {}
const methodSyscall: { readonly [method: string]: string | undefined } = {
  writeFile: "open",
  makeDirectory: "mkdir",
  symlink: "symlink",
  chmod: "chmod",
  utimes: "utime",
  remove: "lstat",
};

/**
 * Returns node's syscall for a `FileSystem` method; a method with no node twin (the seed's own `root` check) keeps its name.
 *
 * **Gotchas**
 *
 * `remove` maps to `lstat`: `rmSync` fails in the `lstat` it opens with (host-probed), not in `rm`.
 *
 * **Example** (Translate a removal syscall)
 *
 * ```ts
 * import { syscallForMethod } from "@beep/test-runner/internal/ports";
 *
 * console.log(syscallForMethod("remove")) // lstat
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const syscallForMethod = (method: string): string => methodSyscall[method] ?? method;

/**
 * Runs an effect synchronously and translates typed `PlatformError` failures into node-shaped errors.
 *
 * **Details**
 *
 * A typed `PlatformError` failure is rethrown as the node-shaped error a `node:fs` call would throw (`code`, `syscall`, `path`) — never a `FiberFailure` wrapper. The code is the failure's own errno when it carries one, else derived from its tag (`BadArgument` is `EINVAL`).
 *
 * **Gotchas**
 *
 * A defect is rethrown unchanged, never converted into an errno.
 *
 * **Example** (Return a successful effect value)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { runNode } from "@beep/test-runner/internal/ports";
 *
 * const value = runNode(Effect.succeed("hello"), () => ({ syscall: "open", path: "/hello.txt" }));
 * console.log(value) // hello
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runNode: {
  (
    describe: (error: PlatformError.PlatformError) => { readonly syscall: string; readonly path: string }
  ): <A>(effect: Effect.Effect<A, PlatformError.PlatformError>) => A;
  <A>(
    effect: Effect.Effect<A, PlatformError.PlatformError>,
    describe: (error: PlatformError.PlatformError) => { readonly syscall: string; readonly path: string }
  ): A;
} = dual(
  2,
  <A>(
    effect: Effect.Effect<A, PlatformError.PlatformError>,
    describe: (error: PlatformError.PlatformError) => { readonly syscall: string; readonly path: string }
  ): A => {
    const exit = Effect.runSyncExit(effect);
    if (Exit.isSuccess(exit)) return exit.value;
    const error = Cause.findErrorOption(exit.cause);
    if (O.isNone(error)) throw Cause.squash(exit.cause);
    const reason = error.value.reason;
    const code =
      reason._tag === "BadArgument"
        ? "EINVAL"
        : P.hasProperty(reason.cause, "code") && P.isString(reason.cause.code)
          ? reason.cause.code
          : fallbackErrnoForTag(reason._tag);
    const { syscall, path } = describe(error.value);
    throw nodeErrno(code, syscall, path);
  }
);
