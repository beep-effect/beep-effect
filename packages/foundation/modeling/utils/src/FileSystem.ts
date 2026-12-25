/**
 * A module containing utilities for interacting with the file system.
 *
 * **Details**
 *
 * `existsSync` is a synchronous, layer-free `Effect` wrapper over Node's
 * `node:fs`, so callers can run it with `Effect.runSync` without providing a
 * `FileSystem` layer. Everything else goes through `effect/FileSystem`; path
 * helpers live in the sibling `Path` module.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $UtilsId } from "@beep/identity/packages";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as S from "effect/Schema";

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

type NodeFs = typeof import("node:fs");

let nfsHandle: Option.Option<NodeFs> = Option.none();
const NFS = (): Option.Option<NodeFs> => {
  if (Option.isNone(nfsHandle)) {
    nfsHandle = Option.fromUndefinedOr(globalThis.process?.getBuiltinModule?.("node:fs"));
  }
  return nfsHandle;
};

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
  Effect.suspend(() =>
    Option.match(NFS(), {
      onNone: () => Effect.die(NodeFileSystemUnavailableError.make({ module: "node:fs" })),
      onSome: (nfs) => Effect.sync(() => nfs.existsSync(path)),
    })
  );
