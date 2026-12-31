import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import type { WorkspaceRootNotFoundError, WorkspaceRootShape } from "../WorkspaceRoot.ts"
import { $RepoWorkspacesId } from "./RepoWorkspacesId.ts"

const $I = $RepoWorkspacesId.create("internal/layerRoot")

class AmbientCwdUnavailableError extends S.TaggedError<AmbientCwdUnavailableError, { readonly brand: unique symbol }>(
  $I`AmbientCwdUnavailableError`
)(
  "AmbientCwdUnavailableError",
  { message: S.String },
  $I.annoteError<AmbientCwdUnavailableError>("AmbientCwdUnavailableError", {
    description: "The host has no current directory and the caller omitted cwd."
  })
) {}

class LayerRootOptions extends S.Opaque<LayerRootOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    cwd: S.optionalKey(S.String).pipe(
      $I.annoteKey("LayerRootOptions.cwd", {
        description: "The starting directory, with ambient cwd read only on use when omitted."
      })
    ),
    stopAt: S.optionalKey(S.String).pipe(
      $I.annoteKey("LayerRootOptions.stopAt", {
        description: "The inclusive root-search boundary; absent means no ceiling."
      })
    )
  }).pipe(
    $I.annoteSchema("LayerRootOptions", {
      description: "Plain shared root options with an unresolved ambient cwd default."
    })
  )
) {}

/**
 * Reads a host's current directory, or `None` when the host exposes none.
 *
 * **Details**
 *
 * The seam {@link ambientCwd} reads `globalThis.process` through, so a host
 * without a `cwd` is testable without removing the test runner's own process.
 *
 * **Example** (Read a host directory)
 *
 * ```ts
 * import { cwdOf } from "./layerRoot.ts";
 *
 * console.log(cwdOf({ cwd: () => "/repo" })); // Some("/repo")
 * console.log(cwdOf(undefined)); // None
 * ```
 *
 * @category utilities
 */
export const cwdOf = (host: { readonly cwd?: (() => string) | undefined } | undefined): O.Option<string> =>
  O.fromUndefinedOr(host?.cwd?.())

const ambientCwd: Effect.Effect<string> = Effect.suspend(() =>
  O.match(cwdOf(globalThis.process), {
    onNone: () =>
      Effect.die(
        AmbientCwdUnavailableError.make({
          message: "repo-workspaces: no ambient current directory; pass an explicit cwd"
        })
      ),
    onSome: Effect.succeed
  })
)

/**
 * Resolves the workspace root a layer's options name.
 *
 * **Details**
 *
 * Reads the ambient directory through {@link ambientCwd} at first use, not at
 * layer construction.
 *
 * **Example** (Resolve an explicit starting directory)
 *
 * ```ts
 * import { findLayerRoot } from "./layerRoot.ts";
 * import type { WorkspaceRootShape } from "@beep/repo-workspaces/WorkspaceRoot";
 * import * as Effect from "effect/Effect";
 * import { dual } from "effect/Function";
 *
 * const roots: WorkspaceRootShape = { find: dual((args) => typeof args[0] === "string", (cwd: string) => Effect.succeed(cwd)) };
 * const program = findLayerRoot(roots, { cwd: "/repo" });
 * console.log(Effect.runSync(program)); // /repo
 * ```
 *
 * @category utilities
 */
export const findLayerRoot: {
  (
    options: typeof LayerRootOptions.Encoded | undefined
  ): (roots: WorkspaceRootShape) => Effect.Effect<string, WorkspaceRootNotFoundError>
  (
    roots: WorkspaceRootShape,
    options: typeof LayerRootOptions.Encoded | undefined
  ): Effect.Effect<string, WorkspaceRootNotFoundError>
} = dual(
  2,
  Effect.fnUntraced(function* (roots: WorkspaceRootShape, options: typeof LayerRootOptions.Encoded | undefined) {
    const stopAt = options?.stopAt
    const cwd = options?.cwd === undefined ? yield* ambientCwd : options.cwd
    return yield* roots.find(cwd, stopAt === undefined ? undefined : { stopAt })
  })
)
