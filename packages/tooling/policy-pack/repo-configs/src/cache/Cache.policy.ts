/**
 * Turbo task configuration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $RepoConfigsId } from "../internal/RepoConfigsId.ts"

const $I = $RepoConfigsId.create("cache/Cache.policy")

/**
 * **Example** (Validate CacheTaskConfiguration)
 *
 * ```ts
 * import { CacheTaskConfiguration } from "@beep/repo-configs/cache"
 * const config = CacheTaskConfiguration.make({ cache: true, inputs: ["$TURBO_DEFAULT$"], env: [], passThroughEnv: [], outputs: [], dependsOn: [], persistent: false, interactive: false, interruptible: false, outputLogs: "full" })
 * console.assert(!config.persistent)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CacheTaskConfiguration extends S.Opaque<CacheTaskConfiguration, { readonly brand: unique symbol }>()(
  S.Struct({
    cache: S.Boolean,
    inputs: S.Array(S.String),
    env: S.Array(S.String),
    passThroughEnv: S.Array(S.String),
    outputs: S.Array(S.String),
    dependsOn: S.Array(S.String),
    persistent: S.Boolean,
    interactive: S.Boolean,
    interruptible: S.Boolean,
    outputLogs: S.NonEmptyString
  }).pipe(
    $I.annoteSchema("CacheTaskConfiguration", {
      description: "Reviewed effective Turbo settings, including dependency and persistence boundaries."
    })
  )
) {}
