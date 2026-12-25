/**
 * Typed hosted URLs on the public origin.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $PublicSiteId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { PublicOrigin } from "./PublicOrigin.schema.ts";
import { PathRoute, SiteRoute } from "./SiteRoute.schema.ts";

const $I = $PublicSiteId.create("HostedUrl");

/**
 * **Details**
 *
 * The path is relative to the route: one or more non-empty `/`-separated
 * segments with no whitespace, no backslash, no `?` or `#`, and no `.` or `..`
 * segment, percent-encoded (`%2e`, any case) or not, so a decoded path cannot
 * leave its route after URL parsing or add a query or fragment.
 *
 * **Example** (Validate a nested path)
 *
 * ```ts import.meta.vitest name="Validate a nested path"
 * import { SitePath } from "@beep/public-site/HostedUrl.schema"
 * import * as S from "effect/Schema"
 *
 * S.is(SitePath)("identity/Id") // => true
 * S.is(SitePath)("/identity") // => false
 * S.is(SitePath)("../escape") // => false
 * S.is(SitePath)("page?query") // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const SitePath = S.String.pipe(
  S.check(S.isPattern(/^(?!(?:\.|%2e){1,2}(?:\/|$))(?!.*\/(?:\.|%2e){1,2}(?:\/|$))[^/\\\s?#]+(?:\/[^/\\\s?#]+)*$/iu)),
  $I.annoteSchema("SitePath", {
    description:
      "A relative path below a reserved route: non-empty segments, no whitespace or backslash, no query or fragment, no plain or percent-encoded dot segments.",
  })
);

/**
 * Relative path string decoded by {@link SitePath}.
 *
 * @category models
 * @since 0.0.0
 */
export type SitePath = typeof SitePath.Type;

/**
 * Schema for any URL on the public origin that `hostedUrl` can produce.
 *
 * **Example** (Recognize a hosted URL)
 *
 * ```ts import.meta.vitest name="Recognize a hosted URL"
 * import { HostedUrl } from "@beep/public-site/HostedUrl.schema"
 * import * as S from "effect/Schema"
 *
 * S.is(HostedUrl)("https://beep-effect.com/docs") // => true
 * S.is(HostedUrl)("https://beep-effect.com/docs/identity/Id") // => true
 * S.is(HostedUrl)("https://beep-effect.com/llms.txt/extra") // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const HostedUrl = S.Union([
  S.TemplateLiteral([PublicOrigin, "/", SiteRoute]),
  S.TemplateLiteral([PublicOrigin, "/", PathRoute, "/", S.String]),
]).pipe(
  $I.annoteSchema("HostedUrl", {
    description: "A URL on the public origin under one of the reserved routes.",
  })
);

/**
 * URL string decoded by {@link HostedUrl}.
 *
 * @category models
 * @since 0.0.0
 */
export type HostedUrl = typeof HostedUrl.Type;

/**
 * Relative path inputs `hostedUrl` accepts: anything except the empty string
 * or a path with a leading `/`.
 *
 * **Example** (Check a nested path type)
 *
 * ```ts
 * import type { SitePathInput } from "@beep/public-site/HostedUrl.schema"
 *
 * const path: SitePathInput<"identity/Id"> = "identity/Id"
 * void path
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type SitePathInput<Path extends string> = Path extends "" | `/${string}` ? never : Path;

/**
 * Exact URL type `hostedUrl` returns for `Route` and an optional `Path`.
 *
 * **Example** (Name a hosted URL type)
 *
 * ```ts
 * import type { HostedUrlOf } from "@beep/public-site/HostedUrl.schema"
 *
 * const url: HostedUrlOf<"docs", "identity"> = "https://beep-effect.com/docs/identity"
 * void url
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type HostedUrlOf<Route extends SiteRoute, Path extends string | undefined = undefined> = Path extends string
  ? `${PublicOrigin}/${Route}/${Path}`
  : `${PublicOrigin}/${Route}`;

/**
 * Build the hosted URL of a reserved route, optionally with a nested path.
 *
 * **Details**
 *
 * The return type is the exact URL template. File routes (`llms.txt`,
 * `sitemap.xml`) take no path. A literal path may not be empty or start with
 * `/`; decode a dynamic path through {@link SitePath} first. The path is
 * joined verbatim; an explicit `undefined` path yields the bare route URL.
 *
 * **Example** (Build hosted URLs)
 *
 * ```ts import.meta.vitest name="Build hosted URLs"
 * import { hostedUrl } from "@beep/public-site/HostedUrl.schema"
 *
 * hostedUrl("docs") // => "https://beep-effect.com/docs"
 * hostedUrl("docs", "identity/Id") // => "https://beep-effect.com/docs/identity/Id"
 * hostedUrl("llms.txt") // => "https://beep-effect.com/llms.txt"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const hostedUrl = <const Route extends SiteRoute, const Path extends string | undefined = undefined>(
  route: Route,
  ...path: [Route] extends [PathRoute] ? [path?: Path & SitePathInput<Path & string>] : []
): HostedUrlOf<Route, Path> =>
  O.match(O.flatMap(A.head(path), O.fromUndefinedOr), {
    onNone: () => `${PublicOrigin.literal}/${route}`,
    onSome: (nested) => `${PublicOrigin.literal}/${route}/${nested}`,
  }) as HostedUrlOf<Route, Path>;
