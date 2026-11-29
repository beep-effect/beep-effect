/**
 * Node URL helpers wrapped in `Effect`.
 *
 * **Details**
 *
 * Provides typed wrappers around Node's file URL conversion utilities so
 * path and `file:` URL conversions can participate in Effect workflows.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { defect } from "@beep/identity/Defect";
import { $UtilsId } from "@beep/identity/packages";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as S from "effect/Schema";

const $I = $UtilsId.create("NodeUrl");

class NodeUrlUnavailableError extends S.TaggedError<NodeUrlUnavailableError, { readonly brand: unique symbol }>(
  $I`NodeUrlUnavailableError`
)(
  "NodeUrlUnavailableError",
  {
    module: S.tag("node:url"),
  },
  $I.annoteError<NodeUrlUnavailableError>("NodeUrlUnavailableError", {
    description: "A URL conversion helper was called in a runtime without node:url.",
  })
) {}

/**
 * `node:url` handle, resolved lazily via `process.getBuiltinModule` on first
 * call (never via a static Node import) so browser bundles can import this
 * module — and `@beep/utils/Path`, which re-exports from it — without
 * evaluating Node builtins. Only invoking a helper requires a Node-compatible
 * runtime.
 */
type NodeUrlModule = typeof import("node:url");

let nodeUrlHandle: O.Option<NodeUrlModule> = O.none();
// node:url once found, or none in a runtime without it.
const loadNodeUrl = (): O.Option<NodeUrlModule> => {
  if (O.isNone(nodeUrlHandle)) {
    nodeUrlHandle = O.fromUndefinedOr(globalThis.process?.getBuiltinModule?.("node:url"));
  }
  return nodeUrlHandle;
};

// The sync helper, like Path's, treats a runtime without node:url as a wrong import: the kit's one defect.
const NodeUrl = (): NodeUrlModule =>
  O.match(loadNodeUrl(), {
    onNone: () => defect(NodeUrlUnavailableError.make({ module: "node:url" })),
    onSome: identity,
  });

// The effects fail with their typed error instead: a runtime without node:url is a refused argument, said so.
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

/**
 * Converts a `file:` URL back into a platform path string.
 *
 * **Example** (Convert file URL to path)
 *
 * ```ts
 * import { fileURLToPath } from "@beep/utils/NodeUrl"
 *
 * const path = fileURLToPath(new URL("file:///tmp/beep.txt"))
 * console.log(path)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const fileURLToPath = (url: string | URL): string => NodeUrl().fileURLToPath(url);
