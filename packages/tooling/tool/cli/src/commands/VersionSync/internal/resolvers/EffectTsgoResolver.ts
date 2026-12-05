/**
 * `@effect/tsgo` / `tsrs` compatibility resolver.
 *
 * `effect-tsgo patch --tsrs` (the root `prepare` script) ships an Effect build
 * only for the `tsrs` versions its release lists, and `bun install` fails on
 * any other. A catalog bump can move `tsrs` past what the catalog
 * `@effect/tsgo` supports; this resolver reads that release's supported list
 * and reports `catalog.tsrs` drift back to a supported version.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { A, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { NetworkUnavailableError, VersionDriftItem } from "../../VersionSync.schemas.ts";
import { exactVersionFromSpecifier } from "./RootCatalog.ts";

const $I = $RepoCliId.create("commands/VersionSync/internal/resolvers/EffectTsgoResolver");
const specifierPrefix = Str.replace(/[^~^>=<\s].*$/u, "");

/**
 * Root catalog entry naming the Effect language service package.
 *
 * **Example** (Read the catalog `@effect/tsgo` specifier)
 *
 * ```ts
 * import { EFFECT_TSGO_PACKAGE } from "@beep/repo-cli/test/VersionSync"
 *
 * const catalog: Record<string, string> = { "@effect/tsgo": "0.74.4" }
 * console.log(catalog[EFFECT_TSGO_PACKAGE]) // "0.74.4"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const EFFECT_TSGO_PACKAGE = "@effect/tsgo";

/**
 * Root catalog entry naming the tsrs compiler package that `@effect/tsgo` patches.
 *
 * **Example** (Read the catalog tsrs specifier)
 *
 * ```ts
 * import { TSRS_PACKAGE } from "@beep/repo-cli/test/VersionSync"
 *
 * const catalog: Record<string, string> = { tsrs: "7.1.0-beta.tsrs8" }
 * console.log(catalog[TSRS_PACKAGE]) // "7.1.0-beta.tsrs8"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TSRS_PACKAGE = "tsrs";

const EffectTsgoUpstreamManifest = S.Struct({
  tags: S.Struct({
    tsrs: S.Struct({ latest: S.OptionFromOptionalKey(S.String) }),
  }),
  components: S.Struct({
    tsrs: S.Record(S.String, S.Unknown),
  }),
}).pipe(
  $I.annoteSchema("EffectTsgoUpstreamManifest", {
    description:
      "The tsrs half of an @effect/tsgo release's _packages/tsgo/upstream.json: the tsrs versions it ships a patched build for, and the one it tags latest.",
  })
);

/**
 * The `tsrs` versions one `@effect/tsgo` release can patch.
 *
 * **Example** (Describe the 0.74.4 release)
 *
 * ```ts
 * import { EffectTsgoTsrsSupport } from "@beep/repo-cli/test/VersionSync"
 * import * as O from "effect/Option"
 *
 * const support = EffectTsgoTsrsSupport.make({
 *   tsgoVersion: "0.74.4",
 *   versions: ["7.1.0-beta.tsrs4", "7.1.0-beta.tsrs8"],
 *   latest: O.some("7.1.0-beta.tsrs8"),
 * })
 * console.log(support.versions.length) // 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectTsgoTsrsSupport extends S.Opaque<EffectTsgoTsrsSupport, { readonly brand: unique symbol }>()(
  S.Struct({
    tsgoVersion: S.String,
    versions: S.Array(S.String),
    latest: S.Option(S.String),
  }).pipe(
    $I.annoteSchema("EffectTsgoTsrsSupport", {
      description:
        "The tsrs versions an @effect/tsgo release ships a patched build for, in upstream order, and the one it tags latest.",
    })
  )
) {}

/**
 * URL of the `upstream.json` an `@effect/tsgo` release was built from.
 *
 * **Example** (Locate the 0.74.4 manifest)
 *
 * ```ts
 * import { effectTsgoUpstreamUrl } from "@beep/repo-cli/test/VersionSync"
 *
 * console.log(effectTsgoUpstreamUrl("0.74.4"))
 * // https://raw.githubusercontent.com/Effect-TS/tsgo/%40effect%2Ftsgo%400.74.4/_packages/tsgo/upstream.json
 * ```
 *
 * @param tsgoVersion - Exact `@effect/tsgo` version.
 * @returns The raw GitHub URL of that release tag's `upstream.json`.
 * @category utilities
 * @since 0.0.0
 */
export const effectTsgoUpstreamUrl = (tsgoVersion: string): string =>
  `https://raw.githubusercontent.com/Effect-TS/tsgo/${encodeURIComponent(`${EFFECT_TSGO_PACKAGE}@${tsgoVersion}`)}/_packages/tsgo/upstream.json`;

/**
 * Fetch the `tsrs` versions an `@effect/tsgo` release supports.
 *
 * **Details**
 *
 * Reads `_packages/tsgo/upstream.json` at the release tag
 * `@effect/tsgo@<version>`, the table bundled into `effect-tsgo` that
 * `effect-tsgo patch --tsrs` checks the installed `tsrs` against. A non-2xx
 * answer, a transport failure or an unexpected body fails with
 * {@link NetworkUnavailableError}.
 *
 * **Example** (Fetch the 0.74.4 table)
 *
 * ```ts
 * import { fetchEffectTsgoTsrsSupport } from "@beep/repo-cli/test/VersionSync"
 * import * as Effect from "effect/Effect"
 * import * as FetchHttpClient from "effect/http/FetchHttpClient"
 *
 * const program = fetchEffectTsgoTsrsSupport("0.74.4").pipe(Effect.provide(FetchHttpClient.layer))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param tsgoVersion - Exact `@effect/tsgo` version.
 * @returns The release's supported `tsrs` versions.
 * @category utilities
 * @since 0.0.0
 */
export const fetchEffectTsgoTsrsSupport = Effect.fn("EffectTsgoResolver.fetchEffectTsgoTsrsSupport")(function* (
  tsgoVersion: string
): Effect.fn.Return<EffectTsgoTsrsSupport, NetworkUnavailableError, HttpClient.HttpClient> {
  const httpClient = yield* HttpClient.HttpClient;
  const client = HttpClient.filterStatusOk(httpClient);
  const response = yield* client
    .get(effectTsgoUpstreamUrl(tsgoVersion), { headers: { "User-Agent": "beep-cli/0.0.0" } })
    .pipe(NetworkUnavailableError.mapError(`Fetching upstream.json for ${EFFECT_TSGO_PACKAGE}@${tsgoVersion} failed`));
  const manifest = yield* HttpClientResponse.schemaBodyJson(EffectTsgoUpstreamManifest)(response).pipe(
    NetworkUnavailableError.mapError(`Failed to parse upstream.json for ${EFFECT_TSGO_PACKAGE}@${tsgoVersion}`)
  );
  return EffectTsgoTsrsSupport.make({
    tsgoVersion,
    versions: R.keys(manifest.components.tsrs),
    latest: manifest.tags.tsrs.latest,
  });
});

/**
 * The supported `tsrs` version a catalog moves to: the release's `latest`
 * tag when it is in the supported list, otherwise the last version upstream
 * lists.
 *
 * **Example** (Prefer the latest tag)
 *
 * ```ts
 * import { EffectTsgoTsrsSupport, supportedTsrsTarget } from "@beep/repo-cli/test/VersionSync"
 * import * as O from "effect/Option"
 *
 * const support = EffectTsgoTsrsSupport.make({
 *   tsgoVersion: "0.74.4",
 *   versions: ["7.1.0-beta.tsrs4", "7.1.0-beta.tsrs8"],
 *   latest: O.some("7.1.0-beta.tsrs8"),
 * })
 * console.log(O.getOrNull(supportedTsrsTarget(support))) // 7.1.0-beta.tsrs8
 * ```
 *
 * @param support - The release's supported `tsrs` versions.
 * @returns The target version, or `None` when the release lists none.
 * @category utilities
 * @since 0.0.0
 */
export const supportedTsrsTarget = (support: EffectTsgoTsrsSupport): O.Option<string> =>
  O.orElse(
    O.filter(support.latest, (latest) => A.contains(support.versions, latest)),
    () => A.last(support.versions)
  );

/**
 * The `catalog.tsrs` drift item when the catalog `tsrs` is one the catalog
 * `@effect/tsgo` cannot patch.
 *
 * **Details**
 *
 * The expected specifier keeps the current range prefix. A supported `tsrs`,
 * or a release that lists no `tsrs` version, yields `None`.
 *
 * **Example** (Pin tsrs9 back to tsrs8 for 0.74.4)
 *
 * ```ts
 * import { EffectTsgoTsrsSupport, tsrsSupportDrift } from "@beep/repo-cli/test/VersionSync"
 * import * as O from "effect/Option"
 *
 * const support = EffectTsgoTsrsSupport.make({
 *   tsgoVersion: "0.74.4",
 *   versions: ["7.1.0-beta.tsrs4", "7.1.0-beta.tsrs8"],
 *   latest: O.some("7.1.0-beta.tsrs8"),
 * })
 * const item = tsrsSupportDrift("7.1.0-beta.tsrs9", support)
 * console.log(O.map(item, (drift) => drift.expected)) // Some(7.1.0-beta.tsrs8)
 * ```
 *
 * @param tsrsSpecifier - The catalog `tsrs` version specifier.
 * @param support - The catalog `@effect/tsgo` release's supported `tsrs` versions.
 * @returns The drift item, or `None` when no change is needed.
 * @category utilities
 * @since 0.0.0
 */
export const tsrsSupportDrift: {
  (support: EffectTsgoTsrsSupport): (tsrsSpecifier: string) => O.Option<VersionDriftItem>;
  (tsrsSpecifier: string, support: EffectTsgoTsrsSupport): O.Option<VersionDriftItem>;
} = dual(
  2,
  (tsrsSpecifier: string, support: EffectTsgoTsrsSupport): O.Option<VersionDriftItem> =>
    A.contains(support.versions, exactVersionFromSpecifier(tsrsSpecifier))
      ? O.none()
      : O.map(supportedTsrsTarget(support), (target) =>
          VersionDriftItem.make({
            file: "package.json",
            field: `catalog.${TSRS_PACKAGE}`,
            current: tsrsSpecifier,
            expected: `${specifierPrefix(tsrsSpecifier)}${target}`,
            line: O.none(),
          })
        )
);
