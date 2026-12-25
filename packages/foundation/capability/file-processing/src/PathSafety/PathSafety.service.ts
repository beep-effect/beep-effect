/**
 * Filesystem-backed path-safety operations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Eq from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { PathSafetyError } from "./PathSafety.errors.ts";
import type { PlatformError } from "effect/PlatformError";

/**
 * Check resolved absolute paths for containment with the active platform's path semantics.
 *
 * **Details**
 *
 * The caller must resolve both paths before comparison. This predicate uses
 * `Path.relative`, so separator, drive, and case behavior comes from the active
 * platform instead of string-style inference.
 *
 * **Example** (Check a resolved descendant)
 *
 * ```ts
 * import * as BunPath from "@effect/platform-bun/BunPath"
 * import { isResolvedPathWithinRoot } from "@beep/file-processing/PathSafety"
 * import * as Effect from "effect/Effect";
 * import * as Path from "effect/Path";
 * const program = Effect.gen(function* () {
 *   const path = yield* Path.Path
 *   return isResolvedPathWithinRoot(path, {
 *     root: "/srv/data",
 *     candidate: "/srv/data/file.txt"
 *   })
 * }).pipe(Effect.provide(BunPath.layer))
 *
 * Effect.runPromise(program).then(console.log) // true
 * ```
 *
 * @param path - Platform path service used for the comparison.
 * @param options - Canonical root and candidate paths to compare.
 * @returns `true` when the candidate is the root or one of its descendants.
 * @category predicates
 * @since 0.0.0
 */
export const isResolvedPathWithinRoot: {
  (options: { readonly root: string; readonly candidate: string }): (path: Path.Path) => boolean;
  (path: Path.Path, options: { readonly root: string; readonly candidate: string }): boolean;
} = dual(2, (path: Path.Path, options: { readonly root: string; readonly candidate: string }): boolean => {
  const relative = path.relative(options.root, options.candidate);
  return (
    Eq.equals(relative, "") ||
    (!path.isAbsolute(relative) && !Eq.equals(relative, "..") && !Str.startsWith(`..${path.sep}`)(relative))
  );
});

const canonicalizeRoot = (fs: FileSystem.FileSystem, root: string, candidate: string) =>
  fs.realPath(root).pipe(Effect.mapError((cause) => PathSafetyError.rootNotResolvable({ root, candidate, cause })));

/**
 * Resolve a candidate path against an allowed root and fail closed if it
 * escapes.
 *
 * **Details**
 *
 * The root is canonicalized with `FileSystem.realPath`, then the candidate is
 * resolved relative to that canonical root (`Path.resolve`) and itself
 * canonicalized, following symlinks. The deepest existing ancestor is
 * canonicalized so that not-yet-created write targets are still checked: a
 * missing leaf does not bypass the guard because its real parent is resolved
 * and the unresolved suffix is re-joined and re-validated. The final real path
 * is rejected (typed {@link PathSafetyError}) unless it is contained by the
 * canonical root.
 *
 * This succeeds with the canonical absolute path that callers should use for
 * the actual read or write. Non-regular/device-file rejection is out of scope
 * and left to callers.
 *
 * **Example** (Resolve candidate under root)
 *
 * ```ts
 * import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
 * import * as BunPath from "@effect/platform-bun/BunPath"
 * import { resolvePathWithinRoot } from "@beep/file-processing/PathSafety"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * const program = resolvePathWithinRoot({ root: ".", candidate: "README.md" }).pipe(
 *   Effect.map((resolved) => resolved.endsWith("README.md")),
 *   Effect.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer))
 * )
 *
 * Effect.runPromise(program).then(console.log) // true
 * ```
 *
 * @effects Reads canonical filesystem paths through `FileSystem.realPath` and depends on the platform `Path` service for candidate resolution.
 * @category guards
 * @since 0.0.0
 */
export const resolvePathWithinRoot: (options: {
  readonly root: string;
  readonly candidate: string;
}) => Effect.Effect<string, PathSafetyError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  "PathSafety.resolvePathWithinRoot"
)(function* (options) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const canonicalRoot = yield* canonicalizeRoot(fs, options.root, options.candidate);

  return yield* resolveCandidateWithinCanonicalRoot(fs, path, canonicalRoot, options.candidate);
});

const canonicalizeDeepestExistingAncestor: (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  absolute: string
) => Effect.Effect<string, PlatformError> = Effect.fnUntraced(function* (fs, path, absolute) {
  const tryResolve = (target: string): Effect.Effect<O.Option<string>, never> =>
    fs.realPath(target).pipe(Effect.asSome, Effect.orElseSucceed(O.none<string>));

  let current = absolute;
  let suffix: ReadonlyArray<string> = A.empty<string>();

  while (true) {
    const resolved = yield* tryResolve(current);
    if (O.isSome(resolved)) {
      return A.length(suffix) === 0 ? resolved.value : path.join(resolved.value, ...suffix);
    }

    const parent = path.dirname(current);
    const atFilesystemRoot = Eq.equals(parent, current);
    if (atFilesystemRoot) {
      return yield* fs.realPath(current);
    }

    suffix = A.prepend(suffix, path.basename(current));
    current = parent;
  }
});

const resolveCandidateWithinCanonicalRoot: (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  canonicalRoot: string,
  candidate: string
) => Effect.Effect<string, PathSafetyError> = Effect.fnUntraced(function* (fs, path, canonicalRoot, candidate) {
  if (!path.isAbsolute(canonicalRoot)) {
    return yield* PathSafetyError.canonicalRootNotAbsolute({ root: canonicalRoot, candidate });
  }

  const anchored = path.resolve(canonicalRoot, candidate);
  const canonicalCandidate = yield* canonicalizeDeepestExistingAncestor(fs, path, anchored).pipe(
    Effect.mapError((cause) => PathSafetyError.candidateNotResolvable({ root: canonicalRoot, candidate, cause }))
  );

  if (!isResolvedPathWithinRoot(path, { root: canonicalRoot, candidate: canonicalCandidate })) {
    return yield* PathSafetyError.escapesRoot({
      root: canonicalRoot,
      candidate,
      resolved: canonicalCandidate,
    });
  }

  return canonicalCandidate;
});

/**
 * Resolve a candidate beneath a root that the caller already canonicalized.
 *
 * **Details**
 *
 * Unlike {@link resolvePathWithinRoot}, this guard deliberately does not call
 * `FileSystem.realPath` on `canonicalRoot`. This lets a long-lived service pin
 * its authority boundary during layer construction: if the lexical root is
 * later replaced by a symlink, the candidate canonicalizes outside the pinned
 * root and is rejected instead of silently transferring authority.
 *
 * The caller must supply an absolute path previously returned by
 * `FileSystem.realPath`. Candidate paths and their deepest existing ancestors
 * are still canonicalized on every invocation.
 *
 * **Example** (Resolve under pinned root)
 *
 * ```ts
 * import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
 * import * as BunPath from "@effect/platform-bun/BunPath"
 * import { resolvePathWithinCanonicalRoot } from "@beep/file-processing/PathSafety"
 * import * as Effect from "effect/Effect";
 * import * as FileSystem from "effect/FileSystem";
 * import * as Layer from "effect/Layer";
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem
 *   const canonicalRoot = yield* fs.realPath(".")
 *   return yield* resolvePathWithinCanonicalRoot({ canonicalRoot, candidate: "README.md" })
 * }).pipe(Effect.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer)))
 *
 * Effect.runPromise(program).then(console.log)
 * ```
 *
 * @effects Canonicalizes the candidate path through `FileSystem.realPath` and depends on the platform `Path` service for candidate resolution; never re-canonicalizes the authority root.
 * @category guards
 * @since 0.0.0
 */
export const resolvePathWithinCanonicalRoot: (options: {
  readonly canonicalRoot: string;
  readonly candidate: string;
}) => Effect.Effect<string, PathSafetyError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  "PathSafety.resolvePathWithinCanonicalRoot"
)(function* (options) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return yield* resolveCandidateWithinCanonicalRoot(fs, path, options.canonicalRoot, options.candidate);
});
