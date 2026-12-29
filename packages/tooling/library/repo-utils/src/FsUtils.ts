/**
 * Filesystem utility service for common monorepo operations.
 *
 * Provides effectful wrappers around glob matching, JSON file I/O,
 * path existence checks, and file/directory type queries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoUtilsId } from "@beep/identity/packages";
import { A, thunkFalse } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Glob from "effect/Glob";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PathFilter from "effect/PathFilter";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { DomainError, NoSuchFileError } from "./errors/index.ts";
import { jsonStringifyPretty } from "./JsonUtils.ts";

const $I = $RepoUtilsId.create("FsUtils");
const decodeJsonString = S.decodeUnknownOption(S.fromJsonString(S.Json));

/**
 * Options for glob matching operations.
 *
 * **Example** (Creating GlobOptions with ignore)
 *
 * ```ts
 * import { GlobOptions } from "@beep/repo-utils/FsUtils"
 * const options = GlobOptions.make({
 *   cwd: "src",
 *   ignore: ["*.test.ts"]
 * })
 * console.log(options.cwd)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GlobOptions extends S.Opaque<GlobOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    absolute: S.optionalKey(S.Boolean).annotateKey({
      description: "Return absolute file paths when true.",
    }),
    cwd: S.optionalKey(S.String).annotateKey({
      description: "Directory used as the glob search root.",
    }),
    dot: S.optionalKey(S.Boolean).annotateKey({
      description: "Include dotfiles and dot-directories in glob results when true.",
    }),
    ignore: S.optionalKey(S.Union([S.String, S.Array(S.String)])).annotateKey({
      description: "One or more glob patterns excluded from the search.",
    }),
  }).pipe(
    $I.annoteSchema("GlobOptions", {
      description: "Optional glob matching controls used by FsUtils path queries.",
    })
  )
) {}

const normalizeSource: (source: string) => string = flow(Str.replace(/\/{2,}/g, "/"), Str.replace(/^(?:\.\/)+/, ""));

const isExclusion = Str.startsWith("!");

const compileIgnores = (ignores: ReadonlyArray<string>) =>
  A.map(ignores, (ignore) => {
    const base = Str.replace(/\/+$/, "")(normalizeSource(ignore));
    return Glob.make(`${base}/**`, { dot: true });
  });

type WalkAnchor = {
  readonly cwd: string;
  readonly prefix: string;
  readonly pattern: string;
};

type IgnoreSets = {
  readonly relative: ReadonlyArray<Glob.Glob>;
  readonly absolute: ReadonlyArray<Glob.Glob>;
};

const leadingClimb: (source: string) => string = flow(
  Str.match(/^(?:\.\.\/)+/),
  O.flatMapNullishOr((match) => match[0]),
  O.getOrElse(() => "")
);

const anchorOf = (path: Path.Path, cwd: string, source: string): WalkAnchor => {
  const prefix = path.isAbsolute(source) ? path.parse(source).root : leadingClimb(source);
  return { cwd: path.resolve(cwd, prefix), prefix, pattern: Str.slice(prefix.length)(source) };
};

const isIgnored = (path: Path.Path, ignores: IgnoreSets, anchor: WalkAnchor, match: string): boolean => {
  const reported = path.isAbsolute(anchor.prefix) ? match : `${anchor.prefix}${match}`;
  const absolute = path.resolve(anchor.cwd, match);
  return (
    A.some(ignores.relative, (ignore) => Glob.match(ignore, reported)) ||
    A.some(ignores.absolute, (ignore) => Glob.match(ignore, absolute))
  );
};

const splitPatterns = (
  pattern: string | ReadonlyArray<string>,
  ignore: undefined | string | ReadonlyArray<string>
): { readonly includes: ReadonlyArray<string>; readonly ignores: ReadonlyArray<string> } => {
  const sources = A.map(A.ensure(pattern), normalizeSource);
  return {
    includes: A.filter(sources, (source) => !isExclusion(source)),
    ignores: A.appendAll(A.ensure(ignore ?? A.empty<string>()), A.map(A.filter(sources, isExclusion), Str.slice(1))),
  };
};

const requireDirectory = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, cwd: string) {
  const info = yield* fs.stat(cwd);
  if (info.type !== "Directory") {
    return yield* DomainError.make({ message: `Glob cwd "${cwd}" is not a directory` });
  }
});

/**
 * Shape of the FsUtils service.
 *
 * **Example** (Checking FsUtilsShape method keys)
 *
 * ```ts
 * import type { FsUtilsShape } from "@beep/repo-utils/FsUtils"
 * const methodName = "readJson" satisfies keyof FsUtilsShape
 * console.log(methodName)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export interface FsUtilsShape {
  /**
   * Verify that a path exists on disk, or fail with `NoSuchFileError`.
   *
   * @since 0.0.0
   */
  readonly existsOrThrow: (filePath: string) => Effect.Effect<void, NoSuchFileError>;

  /**
   * Get the parent directory of a path.
   *
   * @since 0.0.0
   */
  readonly getParentDirectory: (filePath: string) => Effect.Effect<string>;

  /**
   * Match files (never directories) using glob patterns.
   *
   * **Details**
   *
   * Effect expands each pattern relative to its root. A leading `!` excludes
   * matches. Ignore patterns also exclude descendants. A leading `../`
   * remains in relative results. Absolute patterns yield absolute paths.
   * Files are deduplicated and sorted. Recursive globs skip directory links
   * and unreadable subdirectories. A missing working directory fails.
   *
   * @since 0.0.0
   */
  readonly globFiles: (
    pattern: string | ReadonlyArray<string>,
    options?: undefined | typeof GlobOptions.Encoded
  ) => Effect.Effect<ReadonlyArray<string>, DomainError>;

  /**
   * Check whether a path is a directory.
   *
   * @since 0.0.0
   */
  readonly isDirectory: (filePath: string) => Effect.Effect<boolean, NoSuchFileError>;

  /**
   * Check whether a path is a regular file.
   *
   * @since 0.0.0
   */
  readonly isFile: (filePath: string) => Effect.Effect<boolean, NoSuchFileError>;

  /**
   * Read a file, apply a transform to its content, and write back only if the
   * content actually changed.
   *
   * @since 0.0.0
   */
  readonly modifyFile: (
    filePath: string,
    transform: (content: string) => string
  ) => Effect.Effect<boolean, NoSuchFileError | DomainError>;

  /**
   * Read and parse a JSON file.
   *
   * Returns `Option.none` when the file content is not valid JSON, while
   * missing-file failures remain in the error channel.
   *
   * @since 0.0.0
   */
  readonly readJson: (filePath: string) => Effect.Effect<O.Option<S.Json>, NoSuchFileError>;

  /**
   * Resolve a path to its canonical absolute form.
   *
   * @since 0.0.0
   */
  readonly realPath: (filePath: string) => Effect.Effect<string, NoSuchFileError>;

  /**
   * Write a value as JSON to a file with 2-space indentation and trailing newline.
   *
   * @since 0.0.0
   */
  readonly writeJson: (filePath: string, json: unknown) => Effect.Effect<void, DomainError>;
}

/**
 * Service tag for `FsUtils`.
 *
 * **Example** (Yielding FsUtils service)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { FsUtils } from "@beep/repo-utils/FsUtils"
 * const program = Effect.gen(function* () {
 *   const fsUtils = yield* FsUtils
 *   return fsUtils
 * })
 * console.log(program)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FsUtils extends Context.Service<FsUtils, FsUtilsShape>()($I`FsUtils`) {}

/**
 * Live layer for `FsUtils` that uses the platform `FileSystem` and `Path`
 * services.
 *
 * **Example** (Providing FsUtilsLive layer)
 *
 * ```ts
 * import * as Layer from "effect/Layer";
 * import { FsUtilsLive } from "@beep/repo-utils/FsUtils"
 * const layer = Layer.provideMerge(FsUtilsLive, Layer.empty)
 * console.log(layer)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const FsUtilsLive: Layer.Layer<FsUtils, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
  FsUtils,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const globFiles: FsUtilsShape["globFiles"] = Effect.fn("FsUtils.globFiles")(
      function* (pattern, options = {}) {
        const cwd = path.resolve(options.cwd ?? ".");
        const { includes, ignores } = splitPatterns(pattern, options.ignore);
        const ignoreSets = {
          relative: compileIgnores(A.filter(ignores, (ignore) => !path.isAbsolute(ignore))),
          absolute: compileIgnores(A.filter(ignores, path.isAbsolute)),
        };
        const prune = A.map(
          A.filter(ignores, (ignore) => Str.startsWith("**/")(ignore)),
          (ignore) => `!${ignore}`
        );
        if (A.some(includes, (include) => !path.isAbsolute(include))) yield* requireDirectory(fs, cwd);

        const expandOne = Effect.fnUntraced(function* (source: string) {
          const anchor = anchorOf(path, cwd, source);
          const filter = PathFilter.select([anchor.pattern, ...prune], { dot: options.dot ?? false });
          const entries = yield* fs.glob(filter, { root: anchor.cwd });
          const matches = yield* Effect.filter(
            entries,
            (entry) =>
              fs.stat(path.resolve(anchor.cwd, entry)).pipe(
                Effect.map((info) => info.type === "File"),
                Effect.orElseSucceed(() => false)
              ),
            { concurrency: 8 }
          );
          return pipe(
            matches,
            A.filter((match) => !isIgnored(path, ignoreSets, anchor, match)),
            A.map((match) => `${anchor.prefix}${match}`)
          );
        });

        const matchesByPattern = yield* Effect.forEach(includes, expandOne, { concurrency: 1 });
        const matched = A.flatten(matchesByPattern);
        const resolved = options.absolute === true ? A.map(matched, (match) => path.resolve(cwd, match)) : matched;
        return pipe(resolved, A.dedupe, A.sort(Order.String));
      },
      (effect, pattern) =>
        Effect.mapError(effect, (cause) =>
          DomainError.make({ cause, message: `Glob failed for pattern "${String(pattern)}"` })
        )
    );

    const readJson: FsUtilsShape["readJson"] = Effect.fn(function* (filePath) {
      return yield* fs.readFileString(filePath).pipe(
        Effect.mapBoth({
          onFailure: (e) => NoSuchFileError.make({ path: filePath, message: `Failed to read file: ${e.message}` }),
          onSuccess: decodeJsonString,
        })
      );
    });

    const writeJson: FsUtilsShape["writeJson"] = Effect.fn(function* (filePath, json) {
      const content = yield* jsonStringifyPretty(json);
      yield* fs
        .writeFileString(filePath, `${content}\n`)
        .pipe(Effect.mapError((e) => DomainError.make({ cause: e, message: `Failed to write JSON to "${filePath}"` })));
    });

    const modifyFile: FsUtilsShape["modifyFile"] = Effect.fn(function* (filePath, transform) {
      const original = yield* fs
        .readFileString(filePath)
        .pipe(
          Effect.mapError((e) =>
            NoSuchFileError.make({ path: filePath, message: `Failed to read file for modification: ${e.message}` })
          )
        );
      const transformed = transform(original);
      if (transformed === original) {
        return false;
      }
      yield* fs
        .writeFileString(filePath, transformed)
        .pipe(
          Effect.mapError((e) => DomainError.make({ cause: e, message: `Failed to write modified file "${filePath}"` }))
        );
      return true;
    });

    const realPath: FsUtilsShape["realPath"] = Effect.fn(function* (filePath) {
      return yield* fs.realPath(filePath).pipe(
        Effect.mapError((e) =>
          NoSuchFileError.make({
            path: filePath,
            message: `Failed to resolve canonical path for "${filePath}": ${e.message}`,
          })
        )
      );
    });

    const existsOrThrow: FsUtilsShape["existsOrThrow"] = Effect.fn(function* (filePath) {
      const exists = yield* fs
        .exists(filePath)
        .pipe(
          Effect.mapError(() =>
            NoSuchFileError.make({ path: filePath, message: `Unable to check existence of "${filePath}"` })
          )
        );
      if (!exists) {
        return yield* NoSuchFileError.make({
          path: filePath,
          message: `Path does not exist: "${filePath}"`,
        });
      }
    });

    const statOrFail: (filePath: string) => Effect.Effect<FileSystem.File.Info, NoSuchFileError> = Effect.fnUntraced(
      function* (filePath) {
        return yield* fs
          .stat(filePath)
          .pipe(
            Effect.mapError(() => NoSuchFileError.make({ path: filePath, message: `Failed to stat "${filePath}"` }))
          );
      }
    );

    const isDirectory: FsUtilsShape["isDirectory"] = Effect.fnUntraced(function* (filePath) {
      const info = yield* statOrFail(filePath);
      return info.type === "Directory";
    });

    const isFile: FsUtilsShape["isFile"] = Effect.fnUntraced(function* (filePath) {
      const info = yield* statOrFail(filePath);
      return info.type === "File";
    });

    const getParentDirectory: FsUtilsShape["getParentDirectory"] = Effect.fnUntraced(function* (filePath) {
      yield* Effect.void;
      return path.dirname(filePath);
    });

    return FsUtils.of({
      globFiles,
      readJson,
      writeJson,
      modifyFile,
      realPath,
      existsOrThrow,
      isDirectory,
      isFile,
      getParentDirectory,
    });
  })
);

/**
 * Check whether a path exists on disk, never failing.
 *
 * **Gotchas**
 *
 * Collapses the repeated `fs.exists(...).pipe(Effect.orElseSucceed(...))`
 * composition into a single helper: any underlying platform failure is treated
 * as "does not exist" and reported as `false`, so the success channel is total.
 *
 * **Example** (Checking path existence safely)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { exists } from "@beep/repo-utils/FsUtils"
 *
 * const program = exists("package.json")
 * console.log(Effect.map(program, (present) => (present ? "found" : "absent")))
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const exists: (filePath: string) => Effect.Effect<boolean, never, FileSystem.FileSystem> = Effect.fn(
  function* (filePath) {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.exists(filePath).pipe(Effect.orElseSucceed(thunkFalse));
  }
);
