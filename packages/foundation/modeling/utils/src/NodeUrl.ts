/**
 * Node URL helpers wrapped in `Effect`.
 *
 * **Details**
 *
 * Provides typed wrappers around Node's file URL conversion utilities so
 * path and `file:` URL conversions can participate in Effect workflows. A
 * helper resolves `node:url` on its first call through
 * `process.getBuiltinModule`, so a browser bundle can load this module.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as PlatformError from "effect/PlatformError";

type NodeUrlModule = typeof import("node:url");

let nodeUrlHandle: O.Option<NodeUrlModule> = O.none();
const loadNodeUrl = (): O.Option<NodeUrlModule> => {
  if (O.isNone(nodeUrlHandle)) {
    nodeUrlHandle = O.fromUndefinedOr(globalThis.process?.getBuiltinModule?.("node:url"));
  }
  return nodeUrlHandle;
};

const withNodeUrl = <A>(
  method: string,
  description: string,
  use: (nodeUrl: NodeUrlModule) => A
): Effect.Effect<A, PlatformError.BadArgument> =>
  Effect.suspend(() =>
    O.match(loadNodeUrl(), {
      onNone: () =>
        Effect.fail(
          new PlatformError.BadArgument({
            module: "Path",
            method,
            description: "node:url is not available in this runtime",
          })
        ),
      onSome: (nodeUrl) =>
        Effect.try({
          try: () => use(nodeUrl),
          catch: () => new PlatformError.BadArgument({ module: "Path", method, description }),
        }),
    })
  );

/**
 * Converts a `file:` URL into a platform path string.
 *
 * **Details**
 *
 * Wraps Node's `fileURLToPath` in `Effect.try`, translating thrown errors
 * into a typed `BadArgument`.
 *
 * **Example** (Convert file URL to path)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { fromFileUrl } from "@beep/utils/NodeUrl"
 *
 * const program = Effect.gen(function* () {
 *   const path = yield* fromFileUrl(new URL("file:///tmp/beep.txt"))
 *   return path
 * })
 *
 * console.log(program)
 * ```
 *
 * **Example** (Recover from invalid URL)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { fromFileUrl } from "@beep/utils/NodeUrl"
 *
 * const invalid = fromFileUrl(new URL("https://example.com/file.txt"))
 *
 * const recovered = Effect.catchTag(invalid, "BadArgument", () =>
 *   Effect.succeed("/tmp/fallback.txt")
 * )
 *
 * console.log(recovered)
 * ```
 *
 * @param url - The `file:` URL to convert.
 * @returns An effect that succeeds with the platform path string.
 * @effects Defers Node URL conversion until the returned Effect is executed and
 * maps thrown conversion errors into `PlatformError.BadArgument`.
 * @category utilities
 * @since 0.0.0
 */
export const fromFileUrl = (url: URL): Effect.Effect<string, PlatformError.BadArgument> =>
  withNodeUrl("fromFileUrl", "URL must be a valid file: URL", (nodeUrl) => nodeUrl.fileURLToPath(url));

/**
 * Converts a platform path string into a `file:` URL.
 *
 * **Details**
 *
 * Wraps Node's `pathToFileURL` in `Effect.try`, translating thrown errors
 * into a typed `BadArgument`.
 *
 * **Example** (Convert path to file URL)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { toFileUrl } from "@beep/utils/NodeUrl"
 *
 * const program = Effect.gen(function* () {
 *   const url = yield* toFileUrl("/tmp/beep.txt")
 *   return url.href
 * })
 *
 * console.log(program)
 * ```
 *
 * **Example** (Recover from empty path)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { toFileUrl } from "@beep/utils/NodeUrl"
 *
 * const recovered = Effect.catchTag(toFileUrl(""), "BadArgument", () =>
 *   Effect.succeed(new URL("file:///tmp/fallback.txt"))
 * )
 *
 * console.log(recovered)
 * ```
 *
 * @param path - The platform path string to convert.
 * @returns An effect that succeeds with a `file:` URL.
 * @effects Defers Node path conversion until the returned Effect is executed and
 * maps thrown conversion errors into `PlatformError.BadArgument`.
 * @category utilities
 * @since 0.0.0
 */
export const toFileUrl = (path: string): Effect.Effect<URL, PlatformError.BadArgument> =>
  withNodeUrl("toFileUrl", "Path must be a valid filesystem path", (nodeUrl) => nodeUrl.pathToFileURL(path));
