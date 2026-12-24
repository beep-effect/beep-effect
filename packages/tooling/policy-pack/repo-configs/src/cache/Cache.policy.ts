/**
 * Turbo task configuration and evidence references.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoConfigsId } from "@beep/identity/packages";
import { Sha256Hex } from "@beep/schema";
import * as S from "effect/Schema";

const $I = $RepoConfigsId.create("cache/Cache.policy");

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
    outputLogs: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("CacheTaskConfiguration", {
      description: "Reviewed effective Turbo settings, including dependency and persistence boundaries.",
    })
  )
) {}

/**
 * **Example** (Validate CacheEvidenceReference)
 *
 * ```ts
 * import { CacheEvidenceReference } from "@beep/repo-configs/cache"
 * import * as S from "effect/Schema"
 * console.assert(!S.is(CacheEvidenceReference)({ path: "/private/raw.log", sha256: "missing" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CacheEvidenceReference extends S.Opaque<CacheEvidenceReference, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.NonEmptyString.check(
      S.isPattern(/^(?:[.@]?[A-Za-z0-9_-][A-Za-z0-9._-]*)(?:\/[.@]?[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/)
    ),
    sha256: Sha256Hex,
  }).pipe(
    $I.annoteSchema("CacheEvidenceReference", {
      description: "Content-addressed portable receipt reference; Cache verifies the referenced bytes.",
    })
  )
) {}
