/**
 * Native DuckDB instance policy and lifecycle helpers.
 *
 * **Details**
 *
 * File-backed opens, READ_ONLY ones included, go through
 * `DuckDBInstance.fromCache`. DuckDB refuses mixed access modes for one file
 * in a process instead of creating private instances that can read reused
 * blocks and release a writer's file lock. In-memory databases always get a
 * private instance. Database options are passed through unchanged.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { thunkUndefined } from "@beep/utils";
import { DuckDBInstance } from "@duckdb/node-api";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import type { DuckDBConnection } from "@duckdb/node-api";

const MEMORY_PATH = ":memory:";

class ResolvedInstance extends Data.Class<{
  readonly path: string;
  readonly options: Record<string, string>;
  readonly cached: boolean;
}> {}

type InstanceInput = {
  readonly databasePath: string;
  readonly databaseOptions?: Record<string, string> | undefined;
};

const isInMemoryPath = (path: string): boolean => path === "" || Str.startsWith(MEMORY_PATH)(path);

const resolveInstance = (input: InstanceInput): ResolvedInstance =>
  new ResolvedInstance({
    path: input.databasePath,
    options: input.databaseOptions ?? {},
    cached: !isInMemoryPath(input.databasePath),
  });

const openNativeInstance = (resolved: ResolvedInstance): Promise<DuckDBInstance> =>
  resolved.cached
    ? DuckDBInstance.fromCache(resolved.path, resolved.options)
    : DuckDBInstance.create(resolved.path, resolved.options);

/**
 * Run a native DuckDB call and ignore any failure it throws.
 *
 * **Example** (Ignoring a throwing native call)
 *
 * ```ts
 * import { ignoreNative } from "./native.ts"
 *
 * // A throwing native call is swallowed instead of propagating.
 * ignoreNative(() => {
 *   throw new Error("native call failed")
 * })
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const ignoreNative = (f: () => void): void => {
  Result.try(f).pipe(Result.getOrElse(thunkUndefined));
};

/**
 * Close a native DuckDB resource while suppressing close-time failures.
 *
 * **Example** (Swallowing close failures)
 *
 * ```ts
 * import { ignoreNativeClose } from "./native.ts"
 *
 * // A throwing close is swallowed instead of propagating during teardown.
 * ignoreNativeClose(() => {
 *   throw new Error("close failed")
 * })
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const ignoreNativeClose: (close: () => void) => void = ignoreNative;

/**
 * Open an unscoped DuckDB instance.
 *
 * **Details**
 *
 * File-backed opens share the process-wide instance cache, so a READ_ONLY open
 * beside an in-process read-write open of the same file is refused. The caller
 * owns closing the instance.
 *
 * **Example** (Opening an in-memory instance)
 *
 * ```ts
 * import { openInstance } from "./native.ts"
 *
 * const instance = openInstance({ databasePath: ":memory:" })
 * ```
 *
 * @internal
 * @category constructors
 * @since 0.0.0
 */
export const openInstance = (input: InstanceInput): Promise<DuckDBInstance> =>
  openNativeInstance(resolveInstance(input));

/**
 * Release a native DuckDB connection and its owning instance.
 *
 * **Example** (Releasing connection and instance)
 *
 * ```ts
 * import { releaseNativeConnection } from "./native.ts"
 *
 * // Effect that closes the connection, then its owning instance, on release.
 * const release = releaseNativeConnection
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const releaseNativeConnection = (native: {
  readonly connection: DuckDBConnection;
  readonly instance: DuckDBInstance;
}): Effect.Effect<void> =>
  Effect.sync(() => {
    ignoreNativeClose(() => native.connection.closeSync());
    ignoreNativeClose(() => native.instance.closeSync());
  });
