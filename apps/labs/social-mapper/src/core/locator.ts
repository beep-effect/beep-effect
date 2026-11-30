/**
 * URL locators for social sites: what a URL denotes and how it is printed.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { MappedLiteralKit } from "@beep/schema/MappedLiteralKit";
import * as A from "effect/Array";
import * as BigDecimal from "effect/BigDecimal";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as UrlParams from "effect/http/UrlParams";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as T from "effect/SchemaTransformation";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import type * as SchemaAST from "effect/SchemaAST";
import type { Account as AccountReference } from "./content.ts";

const $I = $SocialMapperId.create("core/locator");

/**
 * **Example** (Branch on a platform)
 *
 * ```ts import.meta.vitest name="Branch on a platform"
 * import { Platform } from "@/core/locator"
 *
 * Platform.is.youtube("youtube") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Platform = LiteralKit([
  "x",
  "youtube",
  "redgifs",
  "facebook",
  "fansly",
  "instagram",
  "onlyfans",
  "pinterest",
  "snapchat",
  "threads",
  "tiktok",
  "vsco",
  "reddit",
  "dzen",
]).pipe($I.annoteSchema("Platform", { description: "Site whose URLs decode to a locator." }));

/**
 * @category type-level
 * @since 0.0.0
 */
export type Platform = typeof Platform.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Platform {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded =
    | "x"
    | "youtube"
    | "redgifs"
    | "facebook"
    | "fansly"
    | "instagram"
    | "onlyfans"
    | "pinterest"
    | "snapchat"
    | "threads"
    | "tiktok"
    | "vsco"
    | "reddit"
    | "dzen";
}

const TargetKind = LiteralKit(["collection", "post"]).pipe(
  $I.annoteSchema("TargetKind", {
    description: "Whether a locator denotes a listing of posts or one post.",
  })
);

declare namespace TargetKind {
  export type Encoded = "collection" | "post";
}

const text = (identifier: string, pattern: RegExp, description: string) =>
  S.String.check(
    S.isPattern(
      pattern,
      $I.annote(`${identifier}Pattern`, {
        title: identifier,
        description,
        message: `Expected ${Str.uncapitalize(description)}`,
      })
    )
  ).pipe($I.annoteSchema(identifier, { description }));

const unreserved = (identifier: string, ...reserved: ReadonlyArray<string>) => {
  const words = HashSet.fromIterable(reserved);
  return S.makeFilter(
    (segment: string) => !HashSet.has(words, Str.toLowerCase(segment)),
    $I.annote(`${identifier}Unreserved`, {
      title: `Unreserved ${identifier}`,
      description: "Excludes first path segments the site routes to its own pages.",
      message: "Expected an account name, not a path the site reserves.",
    })
  );
};

const notDotSegment = S.makeFilter(
  flow(Str.match(/^(?:\.|%2e)+$/i), O.isNone),
  $I.annote("NotDotSegment", {
    title: "Not a dot segment",
    description: "Excludes names made only of periods, which a URL parser resolves away as path navigation.",
    message: "Expected a name with a character other than a period.",
  })
);

const name = (identifier: string, pattern: RegExp, description: string, ...reserved: ReadonlyArray<string>) =>
  S.String.check(S.isPattern(new RegExp(Str.replaceAll("a-z", "A-Za-z")(pattern.source)))).pipe(
    S.decodeTo(
      text(identifier, pattern, description).check(notDotSegment, unreserved(identifier, ...reserved)),
      T.toLowerCase()
    )
  );

const collectionRoute = <const Prefix extends string, User, Tab>(prefix: Prefix) =>
  T.transform<{ readonly kind: "collection"; readonly user: User; readonly tab: Tab }, readonly [Prefix, User, Tab]>({
    decode: ([, user, tab]) => ({ kind: "collection", user, tab }),
    encode: ({ user, tab }) => [prefix, user, tab],
  });

const Slug = text("Slug", /^[^/?#]+$/, "One path segment a site prints for readers and ignores when routing.");

declare namespace Slug {
  export type Encoded = string;
}

const PostNumber = text("PostNumber", /^\d{1,20}$/, "A decimal identifier of at most twenty digits.");

declare namespace PostNumber {
  export type Encoded = string;
}

const XHandle = name(
  "XHandle",
  /^[a-z0-9_]{1,15}$/,
  "An X handle of one to fifteen letters, digits or underscores.",
  "home",
  "explore",
  "i",
  "search",
  "settings",
  "notifications",
  "messages"
);

declare namespace XHandle {
  export type Encoded = string;
}

const YouTubeHandle = name("YouTubeHandle", /^[a-z0-9_.-]{3,30}$/, "A YouTube handle without its leading @.");

declare namespace YouTubeHandle {
  export type Encoded = string;
}
const YouTubeChannelId = text("YouTubeChannelId", /^UC[A-Za-z0-9_-]{22}$/, "A YouTube channel ID beginning with UC.");

declare namespace YouTubeChannelId {
  export type Encoded = string;
}
const YouTubeLegacyName = name(
  "YouTubeLegacyName",
  /^[a-z0-9]{1,20}$/,
  "A username from the retired /user/ channel URL."
);

declare namespace YouTubeLegacyName {
  export type Encoded = string;
}
const YouTubeCustomName = name(
  "YouTubeCustomName",
  /^[a-z0-9_.%-]{1,100}$/,
  "A name from the retired /c/ custom channel URL, percent-encoded where it is not ASCII."
);

declare namespace YouTubeCustomName {
  export type Encoded = string;
}
const YouTubeVideoId = text("YouTubeVideoId", /^[A-Za-z0-9_-]{11}$/, "An eleven-character YouTube video ID.");

declare namespace YouTubeVideoId {
  export type Encoded = string;
}
const RedGifsUser = name("RedGifsUser", /^[a-z0-9._-]{1,64}$/, "A RedGifs username.");

declare namespace RedGifsUser {
  export type Encoded = string;
}
const RedGifsClipId = name("RedGifsClipId", /^[a-z0-9-]{2,100}$/, "A lowercase RedGifs clip identifier.");

declare namespace RedGifsClipId {
  export type Encoded = string;
}

const XTab = MappedLiteralKit([
  ["", "tweets"],
  ["/media", "media"],
  ["/with_replies", "replies"],
  ["/highlights", "highlights"],
]).pipe($I.annoteSchema("XTab", { description: "Path suffix of an X account route and the timeline tab it selects." }));

declare namespace XTab {
  export type Encoded = "" | "/media" | "/with_replies" | "/highlights";
}

/**
 * **Example** (Print an X replies tab as its URL)
 *
 * ```ts import.meta.vitest name="Print an X replies tab as its URL"
 * import { LocatorFromUrl, XCollection, XLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const replies = XCollection.make({ handle: "jack", tab: "replies" })
 * S.encodeOption(LocatorFromUrl)(XLocator.make({ target: replies })) // => O.some("https://x.com/jack/with_replies")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class XCollection extends S.Opaque<
  XCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    handle: XHandle,
    tab: S.toType(XTab),
  }).pipe($I.annoteSchema("XCollection", { description: "One timeline tab of an X account." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace XCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly handle: XHandle.Encoded;
    readonly kind: "collection";
    readonly tab: "tweets" | "media" | "replies" | "highlights";
  }
}

/**
 * **Example** (Keep an X status out of the timeline cases)
 *
 * ```ts import.meta.vitest name="Keep an X status out of the timeline cases"
 * import { XPost, XTarget } from "@/core/locator"
 *
 * const status = XPost.make({ handle: "jack", id: "20" })
 * XTarget.guards.collection(status) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class XPost extends S.Opaque<XPost, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("post"), handle: XHandle, id: PostNumber }).pipe(
    $I.annoteSchema("XPost", { description: "One X status and the account that posted it." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace XPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly handle: XHandle.Encoded;
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
  }
}

/**
 * **Example** (Build an X media tab)
 *
 * ```ts import.meta.vitest name="Build an X media tab"
 * import { XTarget } from "@/core/locator"
 *
 * const target = XTarget.cases.collection.make({ handle: "jack", tab: "media" })
 * XTarget.guards.collection(target) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const XTarget = TargetKind.mapMembers(() => Tuple.make(XCollection, XPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("XTarget", { description: "What an X URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type XTarget = typeof XTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace XTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = XCollection.Encoded | XPost.Encoded;
}

const XTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", XHandle, XTab]).pipe(
    S.decodeTo(
      XCollection,
      T.transform({
        decode: ([, handle, tab]) => ({ kind: "collection", handle, tab }),
        encode: ({ handle, tab }) => ["/", handle, tab],
      })
    )
  ),
  S.TemplateLiteralParser(["/", XHandle, "/status/", PostNumber]).pipe(
    S.decodeTo(
      XPost,
      T.transform({
        decode: ([, handle, , id]) => ({ kind: "post", handle, id }),
        encode: ({ handle, id }) => ["/", handle, "/status/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/", XHandle, "/status/", PostNumber, S.Literals(["/photo/", "/video/"]), PostNumber]).pipe(
    S.decodeTo(
      XPost,
      T.transform({
        decode: ([, handle, , id]): typeof XPost.Encoded => ({
          kind: "post",
          handle,
          id,
        }),
        encode: ({ handle, id }) => ["/", handle, "/status/", id, "/photo/", "1"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("XTargetFromRoute", {
    description: "Reads every accepted X route and prints the first one that fits.",
  })
);

declare namespace XTargetFromRoute {
  export type Encoded =
    | `/${XHandle.Encoded}${XTab.Encoded}`
    | `/${XHandle.Encoded}/status/${PostNumber.Encoded}`
    | `/${XHandle.Encoded}/status/${PostNumber.Encoded}${"/photo/" | "/video/"}${PostNumber.Encoded}`;
}

class ChannelByHandle extends S.Opaque<
  ChannelByHandle,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("handle"), handle: YouTubeHandle }).pipe(
    $I.annoteSchema("ChannelByHandle", { description: "Channel named by its current handle." })
  )
) {}

class ChannelById extends S.Opaque<
  ChannelById,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("id"), id: YouTubeChannelId }).pipe(
    $I.annoteSchema("ChannelById", { description: "Channel named by its permanent identifier." })
  )
) {}

class ChannelByUser extends S.Opaque<
  ChannelByUser,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("user"), name: YouTubeLegacyName }).pipe(
    $I.annoteSchema("ChannelByUser", { description: "Channel named by its legacy username." })
  )
) {}

class ChannelByCustom extends S.Opaque<
  ChannelByCustom,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("custom"), name: YouTubeCustomName }).pipe(
    $I.annoteSchema("ChannelByCustom", {
      description: "Channel named by the custom URL it claimed before handles replaced them.",
    })
  )
) {}

const YouTubeChannelFromPath = S.Union([
  S.TemplateLiteralParser(["/@", YouTubeHandle]).pipe(
    S.decodeTo(
      ChannelByHandle,
      T.transform({
        decode: ([, handle]) => ({ by: "handle", handle }),
        encode: ({ handle }) => ["/@", handle],
      })
    )
  ),
  S.TemplateLiteralParser(["/channel/", YouTubeChannelId]).pipe(
    S.decodeTo(
      ChannelById,
      T.transform({
        decode: ([, id]) => ({ by: "id", id }),
        encode: ({ id }) => ["/channel/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/user/", YouTubeLegacyName]).pipe(
    S.decodeTo(
      ChannelByUser,
      T.transform({
        decode: ([, name]) => ({ by: "user", name }),
        encode: ({ name }) => ["/user/", name],
      })
    )
  ),
  S.TemplateLiteralParser(["/c/", YouTubeCustomName]).pipe(
    S.decodeTo(
      ChannelByCustom,
      T.transform({
        decode: ([, name]) => ({ by: "custom", name }),
        encode: ({ name }) => ["/c/", name],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("YouTubeChannelFromPath", {
    description: "Reads and prints the four ways a YouTube path names a channel.",
  })
);

declare namespace YouTubeChannelFromPath {
  export type Encoded =
    | `/@${YouTubeHandle.Encoded}`
    | `/channel/${YouTubeChannelId.Encoded}`
    | `/user/${YouTubeLegacyName.Encoded}`
    | `/c/${YouTubeCustomName.Encoded}`;
}

const YouTubeTab = MappedLiteralKit([
  ["", "home"],
  ["/videos", "videos"],
  ["/shorts", "shorts"],
  ["/streams", "streams"],
]).pipe(
  $I.annoteSchema("YouTubeTab", {
    description: "Path suffix of a YouTube channel route and the channel tab it selects.",
  })
);

declare namespace YouTubeTab {
  export type Encoded = "" | "/videos" | "/shorts" | "/streams";
}

/**
 * **Example** (Point at the live streams of a channel by its ID)
 *
 * ```ts import.meta.vitest name="Point at the live streams of a channel by its ID"
 * import { LocatorFromUrl, YouTubeCollection, YouTubeLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const streams = YouTubeCollection.make({
 *   channel: { by: "id", id: "UCHnyfMqiRRG1u-2MsSQLbXA" },
 *   tab: "streams",
 * })
 * S.encodeOption(LocatorFromUrl)(YouTubeLocator.make({ target: streams })) // => O.some("https://www.youtube.com/channel/UCHnyfMqiRRG1u-2MsSQLbXA/streams")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YouTubeCollection extends S.Opaque<
  YouTubeCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    channel: YouTubeChannelFromPath,
    tab: S.toType(YouTubeTab),
  }).pipe($I.annoteSchema("YouTubeCollection", { description: "One tab of a YouTube channel." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace YouTubeCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly channel: YouTubeChannelFromPath.Encoded;
    readonly kind: "collection";
    readonly tab: "home" | "videos" | "shorts" | "streams";
  }
}

/**
 * **Example** (Tell a YouTube video from a channel tab)
 *
 * ```ts import.meta.vitest name="Tell a YouTube video from a channel tab"
 * import { YouTubeTarget, YouTubeVideo } from "@/core/locator"
 *
 * const video = YouTubeVideo.make({ id: "dQw4w9WgXcQ" })
 * YouTubeTarget.match(video, { collection: () => "channel tab", post: () => "video" }) // => "video"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YouTubeVideo extends S.Opaque<
  YouTubeVideo,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), id: YouTubeVideoId }).pipe(
    $I.annoteSchema("YouTubeVideo", { description: "One YouTube video, which does not name its channel." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace YouTubeVideo {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: YouTubeVideoId.Encoded;
    readonly kind: "post";
  }
}

/**
 * **Example** (Recognize a YouTube video target)
 *
 * ```ts import.meta.vitest name="Recognize a YouTube video target"
 * import { YouTubeTarget } from "@/core/locator"
 *
 * const video = YouTubeTarget.cases.post.make({ id: "dQw4w9WgXcQ" })
 * YouTubeTarget.guards.post(video) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YouTubeTarget = TargetKind.mapMembers(() => Tuple.make(YouTubeCollection, YouTubeVideo)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("YouTubeTarget", { description: "What a YouTube URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type YouTubeTarget = typeof YouTubeTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace YouTubeTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = YouTubeCollection.Encoded | YouTubeVideo.Encoded;
}

const YouTubeTargetFromRoute = S.Union([
  S.TemplateLiteralParser([S.toEncoded(YouTubeChannelFromPath), YouTubeTab]).pipe(
    S.decodeTo(
      YouTubeCollection,
      T.transform({
        decode: ([channel, tab]) => ({ kind: "collection", channel, tab }),
        encode: ({ channel, tab }) => [channel, tab],
      })
    )
  ),
  S.TemplateLiteralParser(["/watch?v=", YouTubeVideoId]).pipe(
    S.decodeTo(
      YouTubeVideo,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/watch?v=", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/shorts/", YouTubeVideoId]).pipe(
    S.decodeTo(
      YouTubeVideo,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/shorts/", id],
      })
    )
  ),
  S.TemplateLiteralParser([S.Literals(["/live/", "/embed/"]), YouTubeVideoId]).pipe(
    S.decodeTo(
      YouTubeVideo,
      T.transform({
        decode: ([, id]): typeof YouTubeVideo.Encoded => ({ kind: "post", id }),
        encode: ({ id }) => ["/live/", id],
      })
    )
  ),
  S.TemplateLiteralParser([
    S.toEncoded(YouTubeChannelFromPath),
    S.Literals(["/featured", "/about", "/playlists", "/community", "/posts", "/live"]),
  ]).pipe(
    S.decodeTo(
      YouTubeCollection,
      T.transform({
        decode: ([channel]): typeof YouTubeCollection.Encoded => ({
          kind: "collection",
          channel,
          tab: "home",
        }),
        encode: ({ channel }) => [channel, "/featured"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("YouTubeTargetFromRoute", {
    description: "Reads every accepted YouTube route and prints the first one that fits.",
  })
);

declare namespace YouTubeTargetFromRoute {
  export type Encoded =
    | `${YouTubeChannelFromPath.Encoded}${YouTubeTab.Encoded}`
    | `/watch?v=${YouTubeVideoId.Encoded}`
    | `/shorts/${YouTubeVideoId.Encoded}`
    | `${"/live/" | "/embed/"}${YouTubeVideoId.Encoded}`
    | `${YouTubeChannelFromPath.Encoded}${"/featured" | "/about" | "/playlists" | "/community" | "/posts" | "/live"}`;
}

/**
 * **Example** (Accept a RedGifs listing as a target)
 *
 * ```ts import.meta.vitest name="Accept a RedGifs listing as a target"
 * import { RedGifsCollection, RedGifsTarget } from "@/core/locator"
 * import * as S from "effect/Schema"
 *
 * const listing = RedGifsCollection.make({ user: "example" })
 * S.is(RedGifsTarget)(listing) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedGifsCollection extends S.Opaque<
  RedGifsCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: RedGifsUser }).pipe(
    $I.annoteSchema("RedGifsCollection", { description: "Every clip published by one RedGifs account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedGifsCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: RedGifsUser.Encoded;
  }
}

/**
 * **Example** (Read a RedGifs embed as the clip it plays)
 *
 * ```ts import.meta.vitest name="Read a RedGifs embed as the clip it plays"
 * import { LocatorFromUrl, RedGifsClip } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const clip = RedGifsClip.make({ id: "happyfluffycat" })
 * O.map(S.decodeOption(LocatorFromUrl)("https://redgifs.com/ifr/HappyFluffyCat"), (locator) => locator.target) // => O.some(clip)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedGifsClip extends S.Opaque<
  RedGifsClip,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), id: RedGifsClipId }).pipe(
    $I.annoteSchema("RedGifsClip", { description: "One RedGifs clip, which does not name its account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedGifsClip {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: RedGifsClipId.Encoded;
    readonly kind: "post";
  }
}

/**
 * **Example** (Build a RedGifs account listing)
 *
 * ```ts import.meta.vitest name="Build a RedGifs account listing"
 * import { RedGifsTarget } from "@/core/locator"
 *
 * RedGifsTarget.cases.collection.make({ user: "example" }).kind // => "collection"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RedGifsTarget = TargetKind.mapMembers(() => Tuple.make(RedGifsCollection, RedGifsClip)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("RedGifsTarget", { description: "What a RedGifs URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type RedGifsTarget = typeof RedGifsTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedGifsTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = RedGifsCollection.Encoded | RedGifsClip.Encoded;
}

const RedGifsTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/users/", RedGifsUser]).pipe(
    S.decodeTo(
      RedGifsCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/users/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/watch/", RedGifsClipId]).pipe(
    S.decodeTo(
      RedGifsClip,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/watch/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/users/", RedGifsUser, "/collections"]).pipe(
    S.decodeTo(
      RedGifsCollection,
      T.transform({
        decode: ([, user]): typeof RedGifsCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/users/", user, "/collections"],
      })
    )
  ),
  S.TemplateLiteralParser(["/ifr/", RedGifsClipId]).pipe(
    S.decodeTo(
      RedGifsClip,
      T.transform({
        decode: ([, id]): typeof RedGifsClip.Encoded => ({ kind: "post", id }),
        encode: ({ id }) => ["/ifr/", id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("RedGifsTargetFromRoute", {
    description: "Reads every accepted RedGifs route and prints the first one that fits.",
  })
);

declare namespace RedGifsTargetFromRoute {
  export type Encoded =
    | `/users/${RedGifsUser.Encoded}`
    | `/watch/${RedGifsClipId.Encoded}`
    | `/users/${RedGifsUser.Encoded}/collections`
    | `/ifr/${RedGifsClipId.Encoded}`;
}

const FacebookName = name(
  "FacebookName",
  /^[a-z0-9][a-z0-9.]{0,49}$/,
  "A Facebook page or profile name.",
  "reel",
  "photo",
  "watch",
  "groups",
  "marketplace",
  "profile.php",
  "photo.php",
  "people",
  "share"
);

declare namespace FacebookName {
  export type Encoded = string;
}

class FacebookPageByName extends S.Opaque<
  FacebookPageByName,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("name"), name: FacebookName }).pipe(
    $I.annoteSchema("FacebookPageByName", { description: "Facebook page named by its vanity name." })
  )
) {}

class FacebookPageById extends S.Opaque<
  FacebookPageById,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("id"), id: PostNumber }).pipe(
    $I.annoteSchema("FacebookPageById", { description: "Facebook page named by its numeric identifier." })
  )
) {}

declare namespace FacebookPageById {
  export interface Encoded {
    readonly by: "id";
    readonly id: PostNumber.Encoded;
  }
}

const FacebookPageFromPath = S.Union([
  S.TemplateLiteralParser(["/", FacebookName]).pipe(
    S.decodeTo(
      FacebookPageByName,
      T.transform({
        decode: ([, name]) => ({ by: "name", name }),
        encode: ({ name }) => ["/", name],
      })
    )
  ),
  S.TemplateLiteralParser(["/profile.php?id=", PostNumber]).pipe(
    S.decodeTo(
      FacebookPageById,
      T.transform({
        decode: ([, id]) => ({ by: "id", id }),
        encode: ({ id }) => ["/profile.php?id=", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/people/", Slug, "/", PostNumber]).pipe(
    S.decodeTo(
      FacebookPageById,
      T.transform({
        decode: ([, , , id]): typeof FacebookPageById.Encoded => ({
          by: "id",
          id,
        }),
        encode: ({ id }) => ["/people/", "_", "/", id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("FacebookPageFromPath", {
    description: "Reads the three ways a Facebook route names a page and prints the first that fits.",
  })
);

declare namespace FacebookPageFromPath {
  export type Encoded =
    | `/${FacebookName.Encoded}`
    | `/profile.php?id=${PostNumber.Encoded}`
    | `/people/${Slug.Encoded}/${PostNumber.Encoded}`;
}

const FacebookTab = MappedLiteralKit([
  ["", "posts"],
  ["/photos", "photos"],
  ["/photos_albums", "albums"],
  ["/reels", "reels"],
]).pipe(
  $I.annoteSchema("FacebookTab", { description: "Path suffix of a Facebook page route and the listing it selects." })
);

declare namespace FacebookTab {
  export type Encoded = "" | "/photos" | "/photos_albums" | "/reels";
}

const FacebookPostForm = MappedLiteralKit([
  ["/reel/", "reel"],
  ["/photo?fbid=", "photo"],
  ["/watch?v=", "video"],
]).pipe(
  $I.annoteSchema("FacebookPostForm", {
    description: "Route prefix of a Facebook post and whether it is a reel, a photo or a video.",
  })
);

declare namespace FacebookPostForm {
  export type Encoded = "/reel/" | "/photo?fbid=" | "/watch?v=";
}

/**
 * **Example** (Refuse a tab on a Facebook page known only by number)
 *
 * ```ts import.meta.vitest name="Refuse a tab on a Facebook page known only by number"
 * import { FacebookCollection } from "@/core/locator"
 * import * as S from "effect/Schema"
 *
 * const listing = { kind: "collection", page: { by: "id", id: "100064" }, tab: "photos" }
 * S.is(FacebookCollection)(listing) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FacebookCollection extends S.Opaque<
  FacebookCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    page: FacebookPageFromPath,
    tab: S.toType(FacebookTab),
  })
    .check(
      S.makeFilter(
        ({ page, tab }) => page.by === "name" || tab === "posts",
        $I.annote("FacebookTabNeedsName", {
          title: "Facebook tab needs a page name",
          description: "A page named only by its identifier has no tab routes beyond its posts.",
          message: "Expected a named page for any listing other than posts.",
        })
      )
    )
    .pipe($I.annoteSchema("FacebookCollection", { description: "One listing of a Facebook page." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FacebookCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly page: FacebookPageFromPath.Encoded;
    readonly tab: "posts" | "photos" | "albums" | "reels";
  }
}

/**
 * **Example** (Print a Facebook photo as its canonical link)
 *
 * ```ts import.meta.vitest name="Print a Facebook photo as its canonical link"
 * import { FacebookLocator, FacebookPost, LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const photo = FacebookPost.make({ form: "photo", id: "10150123456789" })
 * S.encodeOption(LocatorFromUrl)(FacebookLocator.make({ target: photo })) // => O.some("https://www.facebook.com/photo?fbid=10150123456789")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FacebookPost extends S.Opaque<
  FacebookPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("post"),
    form: S.toType(FacebookPostForm),
    id: PostNumber,
  }).pipe(
    $I.annoteSchema("FacebookPost", { description: "One Facebook reel, photo or video, which does not name its page." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FacebookPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly form: "reel" | "photo" | "video";
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
  }
}

/**
 * **Example** (Build a Facebook reel target)
 *
 * ```ts import.meta.vitest name="Build a Facebook reel target"
 * import { FacebookTarget } from "@/core/locator"
 *
 * FacebookTarget.cases.post.make({ form: "reel", id: "1234567890" }).kind // => "post"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const FacebookTarget = TargetKind.mapMembers(() => Tuple.make(FacebookCollection, FacebookPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("FacebookTarget", { description: "What a Facebook URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type FacebookTarget = typeof FacebookTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FacebookTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = FacebookCollection.Encoded | FacebookPost.Encoded;
}

const FacebookTargetFromRoute = S.Union([
  S.TemplateLiteralParser([S.toEncoded(FacebookPageFromPath), FacebookTab]).pipe(
    S.decodeTo(
      FacebookCollection,
      T.transform({
        decode: ([page, tab]) => ({ kind: "collection", page, tab }),
        encode: ({ page, tab }) => [page, tab],
      })
    )
  ),
  S.TemplateLiteralParser([FacebookPostForm, PostNumber]).pipe(
    S.decodeTo(
      FacebookPost,
      T.transform({
        decode: ([form, id]) => ({ kind: "post", form, id }),
        encode: ({ form, id }) => [form, id],
      })
    )
  ),
  S.TemplateLiteralParser(["/photo.php?fbid=", PostNumber]).pipe(
    S.decodeTo(
      FacebookPost,
      T.transform({
        decode: ([, id]): typeof FacebookPost.Encoded => ({
          kind: "post",
          form: "photo",
          id,
        }),
        encode: ({ id }) => ["/photo.php?fbid=", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/", FacebookName, "/videos/", PostNumber]).pipe(
    S.decodeTo(
      FacebookPost,
      T.transform({
        decode: ([, , , id]): typeof FacebookPost.Encoded => ({
          kind: "post",
          form: "video",
          id,
        }),
        encode: ({ id }) => ["/", "facebook", "/videos/", id],
      })
    )
  ),
  S.TemplateLiteralParser([S.toEncoded(FacebookPageFromPath), "/about"]).pipe(
    S.decodeTo(
      FacebookCollection,
      T.transform({
        decode: ([page]): typeof FacebookCollection.Encoded => ({
          kind: "collection",
          page,
          tab: "posts",
        }),
        encode: ({ page }) => [page, "/about"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("FacebookTargetFromRoute", {
    description: "Reads every accepted Facebook route and prints the first one that fits.",
  })
);

declare namespace FacebookTargetFromRoute {
  export type Encoded =
    | `${FacebookPageFromPath.Encoded}${FacebookTab.Encoded}`
    | `${FacebookPostForm.Encoded}${PostNumber.Encoded}`
    | `/photo.php?fbid=${PostNumber.Encoded}`
    | `/${FacebookName.Encoded}/videos/${PostNumber.Encoded}`
    | `${FacebookPageFromPath.Encoded}/about`;
}

const FanslyUser = name("FanslyUser", /^[a-z0-9_-]{2,30}$/, "A Fansly username.", "post", "explore", "messages");

declare namespace FanslyUser {
  export type Encoded = string;
}

/**
 * **Example** (Pair a Fansly listing with its platform)
 *
 * ```ts import.meta.vitest name="Pair a Fansly listing with its platform"
 * import { FanslyCollection, Locator } from "@/core/locator"
 *
 * const locator = Locator.cases.fansly.make({ target: FanslyCollection.make({ user: "example" }) })
 * Locator.guards.fansly(locator) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FanslyCollection extends S.Opaque<
  FanslyCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: FanslyUser }).pipe(
    $I.annoteSchema("FanslyCollection", { description: "Every post published by one Fansly account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FanslyCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: FanslyUser.Encoded;
  }
}

/**
 * **Example** (Admit a Fansly post where a post is required)
 *
 * ```ts import.meta.vitest name="Admit a Fansly post where a post is required"
 * import { FanslyPost, Locator, PostLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * const locator = Locator.cases.fansly.make({ target: FanslyPost.make({ id: "512345678901234567" }) })
 * O.isSome(PostLocator.makeOption(locator)) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FanslyPost extends S.Opaque<
  FanslyPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), id: PostNumber }).pipe(
    $I.annoteSchema("FanslyPost", { description: "One Fansly post, which does not name its account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FanslyPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
  }
}

const FanslyTarget = TargetKind.mapMembers(() => Tuple.make(FanslyCollection, FanslyPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("FanslyTarget", { description: "What a Fansly URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type FanslyTarget = typeof FanslyTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FanslyTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = FanslyCollection.Encoded | FanslyPost.Encoded;
}

const FanslyTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", FanslyUser]).pipe(
    S.decodeTo(
      FanslyCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/post/", PostNumber]).pipe(
    S.decodeTo(
      FanslyPost,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/post/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/", FanslyUser, S.Literals(["/posts", "/media"])]).pipe(
    S.decodeTo(
      FanslyCollection,
      T.transform({
        decode: ([, user]): typeof FanslyCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/", user, "/posts"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("FanslyTargetFromRoute", {
    description: "Reads every accepted Fansly route and prints the first one that fits.",
  })
);

declare namespace FanslyTargetFromRoute {
  export type Encoded =
    | `/${FanslyUser.Encoded}`
    | `/post/${PostNumber.Encoded}`
    | `/${FanslyUser.Encoded}${"/posts" | "/media"}`;
}

const InstagramUser = name(
  "InstagramUser",
  /^[a-z0-9_.]{1,30}$/,
  "An Instagram username.",
  "p",
  "reel",
  "reels",
  "stories",
  "explore",
  "accounts",
  "direct",
  "tv",
  "share"
);

declare namespace InstagramUser {
  export type Encoded = string;
}
const InstagramShortcode = text("InstagramShortcode", /^[A-Za-z0-9_-]{5,64}$/, "An Instagram media shortcode.");

declare namespace InstagramShortcode {
  export type Encoded = string;
}

const InstagramKind = LiteralKit(["collection", "stories", "highlight", "post"]).pipe(
  $I.annoteSchema("InstagramKind", { description: "The four things an Instagram URL can denote." })
);

declare namespace InstagramKind {
  export type Encoded = "collection" | "stories" | "highlight" | "post";
}

const InstagramTab = MappedLiteralKit([
  ["", "posts"],
  ["/reels", "reels"],
  ["/tagged", "tagged"],
]).pipe(
  $I.annoteSchema("InstagramTab", {
    description: "Path suffix of an Instagram account route and the grid tab it selects.",
  })
);

declare namespace InstagramTab {
  export type Encoded = "" | "/reels" | "/tagged";
}

const InstagramPostForm = MappedLiteralKit([
  ["/p/", "post"],
  ["/reel/", "reel"],
]).pipe(
  $I.annoteSchema("InstagramPostForm", {
    description: "Route prefix of an Instagram post and whether it is a post or a reel.",
  })
);

declare namespace InstagramPostForm {
  export type Encoded = "/p/" | "/reel/";
}

/**
 * **Example** (Print the URL of an Instagram reels tab)
 *
 * ```ts import.meta.vitest name="Print the URL of an Instagram reels tab"
 * import { InstagramCollection, Locator, LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = Locator.cases.instagram.make({
 *   target: InstagramCollection.make({ user: "natgeo", tab: "reels" }),
 * })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.instagram.com/natgeo/reels")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstagramCollection extends S.Opaque<
  InstagramCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    user: InstagramUser,
    tab: S.toType(InstagramTab),
  }).pipe($I.annoteSchema("InstagramCollection", { description: "One grid tab of an Instagram account." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly tab: "posts" | "reels" | "tagged";
    readonly user: InstagramUser.Encoded;
  }
}

/**
 * **Example** (Drop the story number from an Instagram story link)
 *
 * ```ts import.meta.vitest name="Drop the story number from an Instagram story link"
 * import { InstagramStories, LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeOption(LocatorFromUrl)("https://www.instagram.com/stories/natgeo/3141592653/")
 * O.map(read, (locator) => locator.target) // => O.some(InstagramStories.make({ user: "natgeo" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstagramStories extends S.Opaque<
  InstagramStories,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("stories"), user: InstagramUser }).pipe(
    $I.annoteSchema("InstagramStories", { description: "The current stories of an Instagram account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramStories {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "stories";
    readonly user: InstagramUser.Encoded;
  }
}

/**
 * **Example** (Accept a highlight reel without an account)
 *
 * ```ts import.meta.vitest name="Accept a highlight reel without an account"
 * import { InstagramHighlight, InstagramTarget } from "@/core/locator"
 *
 * const highlight = InstagramHighlight.make({ id: "17912345678901234" })
 * InstagramTarget.guards.highlight(highlight) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstagramHighlight extends S.Opaque<
  InstagramHighlight,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("highlight"), id: PostNumber }).pipe(
    $I.annoteSchema("InstagramHighlight", {
      description: "One Instagram highlight reel, which does not name its account.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramHighlight {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: PostNumber.Encoded;
    readonly kind: "highlight";
  }
}

/**
 * **Example** (Print an Instagram reel without its account)
 *
 * ```ts import.meta.vitest name="Print an Instagram reel without its account"
 * import { InstagramPost, Locator, LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = Locator.cases.instagram.make({
 *   target: InstagramPost.make({ form: "reel", shortcode: "C1a2B3c4D5e" }),
 * })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.instagram.com/reel/C1a2B3c4D5e")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstagramPost extends S.Opaque<
  InstagramPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("post"),
    form: S.toType(InstagramPostForm),
    shortcode: InstagramShortcode,
  }).pipe(
    $I.annoteSchema("InstagramPost", { description: "One Instagram post or reel, which does not name its account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly form: "post" | "reel";
    readonly kind: "post";
    readonly shortcode: InstagramShortcode.Encoded;
  }
}

/**
 * **Example** (Tell Instagram stories from a grid tab)
 *
 * ```ts import.meta.vitest name="Tell Instagram stories from a grid tab"
 * import { InstagramTarget } from "@/core/locator"
 *
 * const stories = InstagramTarget.cases.stories.make({ user: "example" })
 * InstagramTarget.guards.collection(stories) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const InstagramTarget = InstagramKind.mapMembers(() =>
  Tuple.make(InstagramCollection, InstagramStories, InstagramHighlight, InstagramPost)
).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("InstagramTarget", { description: "What an Instagram URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type InstagramTarget = typeof InstagramTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded =
    | InstagramCollection.Encoded
    | InstagramStories.Encoded
    | InstagramHighlight.Encoded
    | InstagramPost.Encoded;
}

const InstagramTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", InstagramUser, InstagramTab]).pipe(
    S.decodeTo(InstagramCollection, collectionRoute("/"))
  ),
  S.TemplateLiteralParser(["/_u/", InstagramUser]).pipe(
    S.decodeTo(
      InstagramCollection,
      T.transform({
        decode: ([, user]): typeof InstagramCollection.Encoded => ({
          kind: "collection",
          user,
          tab: "posts",
        }),
        encode: ({ user }) => ["/_u/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/stories/", InstagramUser]).pipe(
    S.decodeTo(
      InstagramStories,
      T.transform({
        decode: ([, user]) => ({ kind: "stories", user }),
        encode: ({ user }) => ["/stories/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/stories/highlights/", PostNumber]).pipe(
    S.decodeTo(
      InstagramHighlight,
      T.transform({
        decode: ([, id]) => ({ kind: "highlight", id }),
        encode: ({ id }) => ["/stories/highlights/", id],
      })
    )
  ),
  S.TemplateLiteralParser([InstagramPostForm, InstagramShortcode]).pipe(
    S.decodeTo(
      InstagramPost,
      T.transform({
        decode: ([form, shortcode]) => ({ kind: "post", form, shortcode }),
        encode: ({ form, shortcode }) => [form, shortcode],
      })
    )
  ),
  S.TemplateLiteralParser(["/", InstagramUser, InstagramPostForm, InstagramShortcode]).pipe(
    S.decodeTo(
      InstagramPost,
      T.transform({
        decode: ([, , form, shortcode]): typeof InstagramPost.Encoded => ({
          kind: "post",
          form,
          shortcode,
        }),
        encode: ({ form, shortcode }) => ["/", "_", form, shortcode],
      })
    )
  ),
  S.TemplateLiteralParser(["/reels/", InstagramShortcode]).pipe(
    S.decodeTo(
      InstagramPost,
      T.transform({
        decode: ([, shortcode]): typeof InstagramPost.Encoded => ({
          kind: "post",
          form: "reel",
          shortcode,
        }),
        encode: ({ shortcode }) => ["/reels/", shortcode],
      })
    )
  ),
  S.TemplateLiteralParser(["/tv/", InstagramShortcode]).pipe(
    S.decodeTo(
      InstagramPost,
      T.transform({
        decode: ([, shortcode]): typeof InstagramPost.Encoded => ({
          kind: "post",
          form: "post",
          shortcode,
        }),
        encode: ({ shortcode }) => ["/tv/", shortcode],
      })
    )
  ),
  S.TemplateLiteralParser(["/stories/", InstagramUser, "/", PostNumber]).pipe(
    S.decodeTo(
      InstagramStories,
      T.transform({
        decode: ([, user]): typeof InstagramStories.Encoded => ({
          kind: "stories",
          user,
        }),
        encode: ({ user }) => ["/stories/", user, "/", "0"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("InstagramTargetFromRoute", {
    description: "Reads every accepted Instagram route and prints the first one that fits.",
  })
);

declare namespace InstagramTargetFromRoute {
  export type Encoded =
    | `/${InstagramUser.Encoded}${InstagramTab.Encoded}`
    | `/_u/${InstagramUser.Encoded}`
    | `/stories/${InstagramUser.Encoded}`
    | `/stories/highlights/${PostNumber.Encoded}`
    | `${InstagramPostForm.Encoded}${InstagramShortcode.Encoded}`
    | `/${InstagramUser.Encoded}${InstagramPostForm.Encoded}${InstagramShortcode.Encoded}`
    | `${"/reels/" | "/tv/"}${InstagramShortcode.Encoded}`
    | `/stories/${InstagramUser.Encoded}/${PostNumber.Encoded}`;
}

const OnlyFansUser = name(
  "OnlyFansUser",
  /^[a-z][a-z0-9._-]{1,63}$/,
  "An OnlyFans username beginning with a letter.",
  "my",
  "posts",
  "action"
);

declare namespace OnlyFansUser {
  export type Encoded = string;
}

/**
 * **Example** (Read an OnlyFans list link as the whole account)
 *
 * ```ts import.meta.vitest name="Read an OnlyFans list link as the whole account"
 * import { LocatorFromUrl, OnlyFansCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeOption(LocatorFromUrl)("https://onlyfans.com/example/c12")
 * O.map(read, (locator) => locator.target) // => O.some(OnlyFansCollection.make({ user: "example" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class OnlyFansCollection extends S.Opaque<
  OnlyFansCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: OnlyFansUser }).pipe(
    $I.annoteSchema("OnlyFansCollection", { description: "Every post published by one OnlyFans account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace OnlyFansCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: OnlyFansUser.Encoded;
  }
}

/**
 * **Example** (Print an OnlyFans post with its id first)
 *
 * ```ts import.meta.vitest name="Print an OnlyFans post with its id first"
 * import { Locator, LocatorFromUrl, OnlyFansPost } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = Locator.cases.onlyfans.make({ target: OnlyFansPost.make({ user: "example", id: "42" }) })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://onlyfans.com/42/example")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class OnlyFansPost extends S.Opaque<
  OnlyFansPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), user: OnlyFansUser, id: PostNumber }).pipe(
    $I.annoteSchema("OnlyFansPost", { description: "One OnlyFans post and the account that published it." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace OnlyFansPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
    readonly user: OnlyFansUser.Encoded;
  }
}

/**
 * **Example** (Build an OnlyFans post target)
 *
 * ```ts import.meta.vitest name="Build an OnlyFans post target"
 * import { OnlyFansTarget } from "@/core/locator"
 *
 * OnlyFansTarget.cases.post.make({ user: "example", id: "42" }).kind // => "post"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const OnlyFansTarget = TargetKind.mapMembers(() => Tuple.make(OnlyFansCollection, OnlyFansPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("OnlyFansTarget", { description: "What an OnlyFans URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type OnlyFansTarget = typeof OnlyFansTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace OnlyFansTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = OnlyFansCollection.Encoded | OnlyFansPost.Encoded;
}

const OnlyFansTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", OnlyFansUser]).pipe(
    S.decodeTo(
      OnlyFansCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/", PostNumber, "/", OnlyFansUser]).pipe(
    S.decodeTo(
      OnlyFansPost,
      T.transform({
        decode: ([, id, , user]) => ({ kind: "post", user, id }),
        encode: ({ user, id }) => ["/", id, "/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/", OnlyFansUser, S.Literals(["/media", "/photos", "/videos"])]).pipe(
    S.decodeTo(
      OnlyFansCollection,
      T.transform({
        decode: ([, user]): typeof OnlyFansCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/", user, "/media"],
      })
    )
  ),
  S.TemplateLiteralParser(["/", OnlyFansUser, "/c", PostNumber]).pipe(
    S.decodeTo(
      OnlyFansCollection,
      T.transform({
        decode: ([, user]): typeof OnlyFansCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/", user, "/c", "0"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("OnlyFansTargetFromRoute", {
    description: "Reads every accepted OnlyFans route and prints the first one that fits.",
  })
);

declare namespace OnlyFansTargetFromRoute {
  export type Encoded =
    | `/${OnlyFansUser.Encoded}`
    | `/${PostNumber.Encoded}/${OnlyFansUser.Encoded}`
    | `/${OnlyFansUser.Encoded}${"/media" | "/photos" | "/videos"}`
    | `/${OnlyFansUser.Encoded}/c${PostNumber.Encoded}`;
}

const PinterestUser = name(
  "PinterestUser",
  /^[a-z0-9_-]{3,30}$/,
  "A Pinterest username.",
  "pin",
  "ideas",
  "search",
  "today"
);

declare namespace PinterestUser {
  export type Encoded = string;
}

/**
 * **Example** (Refuse a Pinterest path reserved for the site)
 *
 * ```ts import.meta.vitest name="Refuse a Pinterest path reserved for the site"
 * import { PinterestCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * O.isNone(PinterestCollection.makeOption({ user: "ideas" })) // => true
 * O.isSome(PinterestCollection.makeOption({ user: "nasa" })) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PinterestCollection extends S.Opaque<
  PinterestCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: PinterestUser }).pipe(
    $I.annoteSchema("PinterestCollection", { description: "Every pin saved by one Pinterest account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PinterestCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: PinterestUser.Encoded;
  }
}

/**
 * **Example** (Ignore the slug of a Pinterest pin link)
 *
 * ```ts import.meta.vitest name="Ignore the slug of a Pinterest pin link"
 * import { LocatorFromUrl, PinterestPin } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeOption(LocatorFromUrl)("https://www.pinterest.com/pin/cozy-reading-nook--123456789/")
 * O.map(read, (locator) => locator.target) // => O.some(PinterestPin.make({ id: "123456789" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PinterestPin extends S.Opaque<
  PinterestPin,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), id: PostNumber }).pipe(
    $I.annoteSchema("PinterestPin", { description: "One pin, which does not name its account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PinterestPin {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
  }
}

const PinterestTarget = TargetKind.mapMembers(() => Tuple.make(PinterestCollection, PinterestPin)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("PinterestTarget", { description: "What a Pinterest URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PinterestTarget = typeof PinterestTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PinterestTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = PinterestCollection.Encoded | PinterestPin.Encoded;
}

const PinterestTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", PinterestUser]).pipe(
    S.decodeTo(
      PinterestCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/pin/", PostNumber]).pipe(
    S.decodeTo(
      PinterestPin,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/pin/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/", PinterestUser, S.Literals(["/_saved", "/_created", "/pins"])]).pipe(
    S.decodeTo(
      PinterestCollection,
      T.transform({
        decode: ([, user]): typeof PinterestCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/", user, "/_saved"],
      })
    )
  ),
  S.TemplateLiteralParser(["/pin/", Slug, "--", PostNumber]).pipe(
    S.decodeTo(
      PinterestPin,
      T.transform({
        decode: ([, , , id]): typeof PinterestPin.Encoded => ({
          kind: "post",
          id,
        }),
        encode: ({ id }) => ["/pin/", "pin", "--", id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("PinterestTargetFromRoute", {
    description: "Reads every accepted Pinterest route and prints the first one that fits.",
  })
);

declare namespace PinterestTargetFromRoute {
  export type Encoded =
    | `/${PinterestUser.Encoded}`
    | `/pin/${PostNumber.Encoded}`
    | `/${PinterestUser.Encoded}${"/_saved" | "/_created" | "/pins"}`
    | `/pin/${Slug.Encoded}--${PostNumber.Encoded}`;
}

const SnapchatUser = name("SnapchatUser", /^[a-z0-9._-]{3,15}$/, "A Snapchat username.");

declare namespace SnapchatUser {
  export type Encoded = string;
}
const SpotlightId = text("SpotlightId", /^[A-Za-z0-9_-]{8,128}$/, "A Snapchat spotlight identifier.");

declare namespace SpotlightId {
  export type Encoded = string;
}

const SnapchatTab = MappedLiteralKit([
  ["", "profile"],
  ["/stories", "stories"],
  ["/spotlights", "spotlight"],
]).pipe(
  $I.annoteSchema("SnapchatTab", { description: "Path suffix of a Snapchat profile route and the listing it selects." })
);

declare namespace SnapchatTab {
  export type Encoded = "" | "/stories" | "/spotlights";
}

/**
 * **Example** (Read a Snapchat add link as a profile)
 *
 * ```ts import.meta.vitest name="Read a Snapchat add link as a profile"
 * import { LocatorFromUrl, SnapchatCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeOption(LocatorFromUrl)("https://www.snapchat.com/add/djkhaled")
 * O.map(read, (locator) => locator.target) // => O.some(SnapchatCollection.make({ user: "djkhaled", tab: "profile" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SnapchatCollection extends S.Opaque<
  SnapchatCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    user: SnapchatUser,
    tab: S.toType(SnapchatTab),
  }).pipe($I.annoteSchema("SnapchatCollection", { description: "One listing of a public Snapchat profile." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SnapchatCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly tab: "profile" | "stories" | "spotlight";
    readonly user: SnapchatUser.Encoded;
  }
}

/**
 * **Example** (Print a spotlight under the account that posted it)
 *
 * ```ts import.meta.vitest name="Print a spotlight under the account that posted it"
 * import { Locator, LocatorFromUrl, SnapchatSpotlight } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = Locator.cases.snapchat.make({
 *   target: SnapchatSpotlight.make({ user: "djkhaled", id: "W7_EDlXWTBiXAEEniNoMPwAA" }),
 * })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.snapchat.com/@djkhaled/spotlight/W7_EDlXWTBiXAEEniNoMPwAA")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SnapchatSpotlight extends S.Opaque<
  SnapchatSpotlight,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), user: SnapchatUser, id: SpotlightId }).pipe(
    $I.annoteSchema("SnapchatSpotlight", { description: "One spotlight video and the account that posted it." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SnapchatSpotlight {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: SpotlightId.Encoded;
    readonly kind: "post";
    readonly user: SnapchatUser.Encoded;
  }
}

const SnapchatTarget = TargetKind.mapMembers(() => Tuple.make(SnapchatCollection, SnapchatSpotlight)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("SnapchatTarget", { description: "What a Snapchat URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type SnapchatTarget = typeof SnapchatTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SnapchatTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = SnapchatCollection.Encoded | SnapchatSpotlight.Encoded;
}

const SnapchatTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/@", SnapchatUser, SnapchatTab]).pipe(
    S.decodeTo(SnapchatCollection, collectionRoute("/@"))
  ),
  S.TemplateLiteralParser(["/add/", SnapchatUser]).pipe(
    S.decodeTo(
      SnapchatCollection,
      T.transform({
        decode: ([, user]): typeof SnapchatCollection.Encoded => ({
          kind: "collection",
          user,
          tab: "profile",
        }),
        encode: ({ user }) => ["/add/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/@", SnapchatUser, "/spotlight/", SpotlightId]).pipe(
    S.decodeTo(
      SnapchatSpotlight,
      T.transform({
        decode: ([, user, , id]) => ({ kind: "post", user, id }),
        encode: ({ user, id }) => ["/@", user, "/spotlight/", id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("SnapchatTargetFromRoute", {
    description: "Reads every accepted Snapchat route and prints the first one that fits.",
  })
);

declare namespace SnapchatTargetFromRoute {
  export type Encoded =
    | `/@${SnapchatUser.Encoded}${SnapchatTab.Encoded}`
    | `/add/${SnapchatUser.Encoded}`
    | `/@${SnapchatUser.Encoded}/spotlight/${SpotlightId.Encoded}`;
}

const ThreadsUser = name("ThreadsUser", /^[a-z0-9_.]{1,30}$/, "A Threads username without its leading @.");

declare namespace ThreadsUser {
  export type Encoded = string;
}
const ThreadsShortcode = text("ThreadsShortcode", /^[A-Za-z0-9_-]{5,64}$/, "A Threads post shortcode.");

declare namespace ThreadsShortcode {
  export type Encoded = string;
}

const ThreadsTab = MappedLiteralKit([
  ["", "posts"],
  ["/media", "media"],
  ["/replies", "replies"],
  ["/reposts", "reposts"],
]).pipe(
  $I.annoteSchema("ThreadsTab", { description: "Path suffix of a Threads profile route and the tab it selects." })
);

declare namespace ThreadsTab {
  export type Encoded = "" | "/media" | "/replies" | "/reposts";
}

/**
 * **Example** (Print the URL of a Threads replies tab)
 *
 * ```ts import.meta.vitest name="Print the URL of a Threads replies tab"
 * import { Locator, LocatorFromUrl, ThreadsCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = Locator.cases.threads.make({ target: ThreadsCollection.make({ user: "zuck", tab: "replies" }) })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.threads.com/@zuck/replies")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ThreadsCollection extends S.Opaque<
  ThreadsCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    user: ThreadsUser,
    tab: S.toType(ThreadsTab),
  }).pipe($I.annoteSchema("ThreadsCollection", { description: "One tab of a Threads profile." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ThreadsCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly tab: "posts" | "media" | "replies" | "reposts";
    readonly user: ThreadsUser.Encoded;
  }
}

/**
 * **Example** (Lowercase the account of a legacy Threads link)
 *
 * ```ts import.meta.vitest name="Lowercase the account of a legacy Threads link"
 * import { LocatorFromUrl, ThreadsPost } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeOption(LocatorFromUrl)("https://www.threads.net/@Zuck/post/C8a1b2C3d4E")
 * O.map(read, (locator) => locator.target) // => O.some(ThreadsPost.make({ user: "zuck", shortcode: "C8a1b2C3d4E" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ThreadsPost extends S.Opaque<
  ThreadsPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("post"),
    user: ThreadsUser,
    shortcode: ThreadsShortcode,
  }).pipe($I.annoteSchema("ThreadsPost", { description: "One Threads post and the account that posted it." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ThreadsPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "post";
    readonly shortcode: ThreadsShortcode.Encoded;
    readonly user: ThreadsUser.Encoded;
  }
}

const ThreadsTarget = TargetKind.mapMembers(() => Tuple.make(ThreadsCollection, ThreadsPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("ThreadsTarget", { description: "What a Threads URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type ThreadsTarget = typeof ThreadsTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ThreadsTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = ThreadsCollection.Encoded | ThreadsPost.Encoded;
}

const ThreadsTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/@", ThreadsUser, ThreadsTab]).pipe(S.decodeTo(ThreadsCollection, collectionRoute("/@"))),
  S.TemplateLiteralParser(["/@", ThreadsUser, "/post/", ThreadsShortcode]).pipe(
    S.decodeTo(
      ThreadsPost,
      T.transform({
        decode: ([, user, , shortcode]) => ({ kind: "post", user, shortcode }),
        encode: ({ user, shortcode }) => ["/@", user, "/post/", shortcode],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("ThreadsTargetFromRoute", {
    description: "Reads and prints Threads targets as site-relative routes.",
  })
);

declare namespace ThreadsTargetFromRoute {
  export type Encoded =
    | `/@${ThreadsUser.Encoded}${ThreadsTab.Encoded}`
    | `/@${ThreadsUser.Encoded}/post/${ThreadsShortcode.Encoded}`;
}

const TikTokUser = name("TikTokUser", /^[a-z0-9_][a-z0-9_.-]{0,63}$/, "A TikTok username without its leading @.");

declare namespace TikTokUser {
  export type Encoded = string;
}

const TikTokPostForm = MappedLiteralKit([
  ["/video/", "video"],
  ["/photo/", "photo"],
]).pipe(
  $I.annoteSchema("TikTokPostForm", {
    description: "Path segment of a TikTok post route and whether it is a video or a photo post.",
  })
);

declare namespace TikTokPostForm {
  export type Encoded = "/video/" | "/photo/";
}

/**
 * **Example** (Print a TikTok profile URL)
 *
 * ```ts import.meta.vitest name="Print a TikTok profile URL"
 * import { Locator, LocatorFromUrl, TikTokCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const profile = Locator.cases.tiktok.make({ target: TikTokCollection.make({ user: "khaby.lame" }) })
 * S.encodeOption(LocatorFromUrl)(profile) // => O.some("https://www.tiktok.com/@khaby.lame")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TikTokCollection extends S.Opaque<
  TikTokCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: TikTokUser }).pipe(
    $I.annoteSchema("TikTokCollection", { description: "Every post published by one TikTok account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace TikTokCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: TikTokUser.Encoded;
  }
}

/**
 * **Example** (Branch on the form of a TikTok post)
 *
 * ```ts import.meta.vitest name="Branch on the form of a TikTok post"
 * import { TikTokPost, TikTokTarget } from "@/core/locator"
 *
 * const clip = TikTokPost.make({ user: "khaby.lame", form: "video", id: "7234567890123456789" })
 * const label = TikTokTarget.match(clip, {
 *   collection: () => "profile",
 *   post: ({ form }) => `${form} post`,
 * })
 * label // => "video post"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TikTokPost extends S.Opaque<
  TikTokPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("post"),
    user: TikTokUser,
    form: S.toType(TikTokPostForm),
    id: PostNumber,
  }).pipe(
    $I.annoteSchema("TikTokPost", { description: "One TikTok video or photo post and the account that posted it." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace TikTokPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly form: "video" | "photo";
    readonly id: PostNumber.Encoded;
    readonly kind: "post";
    readonly user: TikTokUser.Encoded;
  }
}

/**
 * **Example** (Build a TikTok photo post)
 *
 * ```ts import.meta.vitest name="Build a TikTok photo post"
 * import { TikTokTarget } from "@/core/locator"
 *
 * TikTokTarget.cases.post.make({ user: "example", form: "photo", id: "7" }).form // => "photo"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const TikTokTarget = TargetKind.mapMembers(() => Tuple.make(TikTokCollection, TikTokPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("TikTokTarget", { description: "What a TikTok URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type TikTokTarget = typeof TikTokTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace TikTokTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = TikTokCollection.Encoded | TikTokPost.Encoded;
}

const TikTokTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/@", TikTokUser]).pipe(
    S.decodeTo(
      TikTokCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/@", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/@", TikTokUser, TikTokPostForm, PostNumber]).pipe(
    S.decodeTo(
      TikTokPost,
      T.transform({
        decode: ([, user, form, id]) => ({ kind: "post", user, form, id }),
        encode: ({ user, form, id }) => ["/@", user, form, id],
      })
    )
  ),
  S.TemplateLiteralParser(["/@", TikTokUser, "/live"]).pipe(
    S.decodeTo(
      TikTokCollection,
      T.transform({
        decode: ([, user]): typeof TikTokCollection.Encoded => ({
          kind: "collection",
          user,
        }),
        encode: ({ user }) => ["/@", user, "/live"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("TikTokTargetFromRoute", {
    description: "Reads every accepted TikTok route and prints the first one that fits.",
  })
);

declare namespace TikTokTargetFromRoute {
  export type Encoded =
    | `/@${TikTokUser.Encoded}`
    | `/@${TikTokUser.Encoded}${TikTokPostForm.Encoded}${PostNumber.Encoded}`
    | `/@${TikTokUser.Encoded}/live`;
}

const VscoUser = name("VscoUser", /^[a-z0-9_-]{3,64}$/, "A VSCO username.");

declare namespace VscoUser {
  export type Encoded = string;
}
const VscoMediaId = text("VscoMediaId", /^[A-Za-z0-9-]{8,64}$/, "A VSCO media identifier.");

declare namespace VscoMediaId {
  export type Encoded = string;
}

const VscoPostForm = MappedLiteralKit([
  ["/media/", "image"],
  ["/video/", "video"],
]).pipe(
  $I.annoteSchema("VscoPostForm", {
    description: "Path segment of a VSCO post route and whether it is an image or a video.",
  })
);

declare namespace VscoPostForm {
  export type Encoded = "/media/" | "/video/";
}

/**
 * **Example** (Reject a VSCO name under three characters)
 *
 * ```ts import.meta.vitest name="Reject a VSCO name under three characters"
 * import { VscoCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * O.isSome(VscoCollection.makeOption({ user: "abc" })) // => true
 * O.isSome(VscoCollection.makeOption({ user: "ab" })) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class VscoCollection extends S.Opaque<
  VscoCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), user: VscoUser }).pipe(
    $I.annoteSchema("VscoCollection", { description: "The gallery of one VSCO account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace VscoCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly user: VscoUser.Encoded;
  }
}

/**
 * **Example** (Print the URL of a VSCO image)
 *
 * ```ts import.meta.vitest name="Print the URL of a VSCO image"
 * import { Locator, LocatorFromUrl, VscoPost } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const photo = VscoPost.make({ user: "example", form: "image", id: "5f2a9c1e7b3d" })
 * const print = S.encodeOption(LocatorFromUrl)
 * print(Locator.cases.vsco.make({ target: photo })) // => O.some("https://vsco.co/example/media/5f2a9c1e7b3d")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class VscoPost extends S.Opaque<VscoPost, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("post"),
    user: VscoUser,
    form: S.toType(VscoPostForm),
    id: VscoMediaId,
  }).pipe($I.annoteSchema("VscoPost", { description: "One VSCO image or video and the account that posted it." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace VscoPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly form: "image" | "video";
    readonly id: VscoMediaId.Encoded;
    readonly kind: "post";
    readonly user: VscoUser.Encoded;
  }
}

/**
 * **Example** (Build a VSCO gallery)
 *
 * ```ts import.meta.vitest name="Build a VSCO gallery"
 * import { VscoTarget } from "@/core/locator"
 *
 * VscoTarget.cases.collection.make({ user: "example" }).kind // => "collection"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const VscoTarget = TargetKind.mapMembers(() => Tuple.make(VscoCollection, VscoPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("VscoTarget", { description: "What a VSCO URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type VscoTarget = typeof VscoTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace VscoTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = VscoCollection.Encoded | VscoPost.Encoded;
}

const VscoTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/", VscoUser, "/gallery"]).pipe(
    S.decodeTo(
      VscoCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user, "/gallery"],
      })
    )
  ),
  S.TemplateLiteralParser(["/", VscoUser]).pipe(
    S.decodeTo(
      VscoCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user],
      })
    )
  ),
  S.TemplateLiteralParser(["/", VscoUser, "/images"]).pipe(
    S.decodeTo(
      VscoCollection,
      T.transform({
        decode: ([, user]) => ({ kind: "collection", user }),
        encode: ({ user }) => ["/", user, "/images"],
      })
    )
  ),
  S.TemplateLiteralParser(["/", VscoUser, VscoPostForm, VscoMediaId]).pipe(
    S.decodeTo(
      VscoPost,
      T.transform({
        decode: ([, user, form, id]) => ({ kind: "post", user, form, id }),
        encode: ({ user, form, id }) => ["/", user, form, id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("VscoTargetFromRoute", {
    description: "Reads every accepted VSCO route and prints the first one that fits.",
  })
);

declare namespace VscoTargetFromRoute {
  export type Encoded =
    | `/${VscoUser.Encoded}/gallery`
    | `/${VscoUser.Encoded}`
    | `/${VscoUser.Encoded}/images`
    | `/${VscoUser.Encoded}${VscoPostForm.Encoded}${VscoMediaId.Encoded}`;
}

const RedditUser = name("RedditUser", /^[a-z0-9_-]{3,20}$/, "A Reddit username.");

declare namespace RedditUser {
  export type Encoded = string;
}
const RedditPostId = text("RedditPostId", /^[a-z0-9]{2,12}$/, "A lowercase base-36 Reddit post identifier.");

declare namespace RedditPostId {
  export type Encoded = string;
}

const RedditHome = text(
  "RedditHome",
  /^\/(?:r|u|user)\/[A-Za-z0-9_-]{2,21}$/,
  "Route of the community or user profile a Reddit post was submitted to."
);

declare namespace RedditHome {
  export type Encoded = string;
}

const RedditTab = MappedLiteralKit([
  ["", "overview"],
  ["/submitted", "submitted"],
]).pipe(
  $I.annoteSchema("RedditTab", { description: "Path suffix of a Reddit user route and the listing it selects." })
);

declare namespace RedditTab {
  export type Encoded = "" | "/submitted";
}

/**
 * **Example** (Print a Reddit user's submissions URL)
 *
 * ```ts import.meta.vitest name="Print a Reddit user's submissions URL"
 * import { Locator, LocatorFromUrl, RedditCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const submitted = RedditCollection.make({ user: "spez", tab: "submitted" })
 * const print = S.encodeOption(LocatorFromUrl)
 * print(Locator.cases.reddit.make({ target: submitted })) // => O.some("https://www.reddit.com/user/spez/submitted")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedditCollection extends S.Opaque<
  RedditCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("collection"),
    user: RedditUser,
    tab: S.toType(RedditTab),
  }).pipe($I.annoteSchema("RedditCollection", { description: "One listing of a Reddit user's activity." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedditCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "collection";
    readonly tab: "overview" | "submitted";
    readonly user: RedditUser.Encoded;
  }
}

/**
 * **Example** (Find no owner for a Reddit post)
 *
 * ```ts import.meta.vitest name="Find no owner for a Reddit post"
 * import { Locator, RedditPost, landing } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * const thread = Locator.cases.reddit.make({ target: RedditPost.make({ id: "1abc2d" }) })
 * landing(thread) // => O.none()
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedditPost extends S.Opaque<
  RedditPost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("post"), id: RedditPostId }).pipe(
    $I.annoteSchema("RedditPost", { description: "One Reddit post, which does not name its author." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedditPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id: RedditPostId.Encoded;
    readonly kind: "post";
  }
}

const RedditTarget = TargetKind.mapMembers(() => Tuple.make(RedditCollection, RedditPost)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("RedditTarget", { description: "What a Reddit URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type RedditTarget = typeof RedditTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedditTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = RedditCollection.Encoded | RedditPost.Encoded;
}

const RedditTargetFromRoute = S.Union([
  S.TemplateLiteralParser(["/user/", RedditUser, RedditTab]).pipe(
    S.decodeTo(RedditCollection, collectionRoute("/user/"))
  ),
  S.TemplateLiteralParser(["/u/", RedditUser, RedditTab]).pipe(S.decodeTo(RedditCollection, collectionRoute("/u/"))),
  S.TemplateLiteralParser(["/comments/", RedditPostId]).pipe(
    S.decodeTo(
      RedditPost,
      T.transform({
        decode: ([, id]) => ({ kind: "post", id }),
        encode: ({ id }) => ["/comments/", id],
      })
    )
  ),
  S.TemplateLiteralParser(["/comments/", RedditPostId, "/", Slug]).pipe(
    S.decodeTo(
      RedditPost,
      T.transform({
        decode: ([, id]): typeof RedditPost.Encoded => ({ kind: "post", id }),
        encode: ({ id }) => ["/comments/", id, "/", "_"],
      })
    )
  ),
  S.TemplateLiteralParser([RedditHome, "/comments/", RedditPostId]).pipe(
    S.decodeTo(
      RedditPost,
      T.transform({
        decode: ([, , id]): typeof RedditPost.Encoded => ({ kind: "post", id }),
        encode: ({ id }) => ["/r/all", "/comments/", id],
      })
    )
  ),
  S.TemplateLiteralParser([RedditHome, "/comments/", RedditPostId, "/", Slug]).pipe(
    S.decodeTo(
      RedditPost,
      T.transform({
        decode: ([, , id]): typeof RedditPost.Encoded => ({ kind: "post", id }),
        encode: ({ id }) => ["/r/all", "/comments/", id, "/", "_"],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("RedditTargetFromRoute", {
    description: "Reads every accepted Reddit route and prints the first one that fits.",
  })
);

declare namespace RedditTargetFromRoute {
  export type Encoded =
    | `/user/${RedditUser.Encoded}${RedditTab.Encoded}`
    | `/u/${RedditUser.Encoded}${RedditTab.Encoded}`
    | `/comments/${RedditPostId.Encoded}`
    | `/comments/${RedditPostId.Encoded}/${Slug.Encoded}`
    | `${RedditHome.Encoded}/comments/${RedditPostId.Encoded}`
    | `${RedditHome.Encoded}/comments/${RedditPostId.Encoded}/${Slug.Encoded}`;
}

const DzenName = text("DzenName", /^[A-Za-z0-9_.-]{2,64}$/, "A Dzen channel name.").check(
  notDotSegment,
  unreserved("DzenName", "id")
);

declare namespace DzenName {
  export type Encoded = string;
}
const DzenChannelId = text(
  "DzenChannelId",
  /^[a-f0-9]{24}$/,
  "A twenty-four digit hexadecimal Dzen channel identifier."
);

declare namespace DzenChannelId {
  export type Encoded = string;
}

class DzenChannelByName extends S.Opaque<
  DzenChannelByName,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("name"), name: DzenName }).pipe(
    $I.annoteSchema("DzenChannelByName", { description: "Dzen channel named by its public name." })
  )
) {}

class DzenChannelById extends S.Opaque<
  DzenChannelById,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("id"), id: DzenChannelId }).pipe(
    $I.annoteSchema("DzenChannelById", { description: "Dzen channel named by its identifier." })
  )
) {}

const DzenChannelFromPath = S.Union([
  S.TemplateLiteralParser(["/", DzenName]).pipe(
    S.decodeTo(
      DzenChannelByName,
      T.transform({
        decode: ([, name]) => ({ by: "name", name }),
        encode: ({ name }) => ["/", name],
      })
    )
  ),
  S.TemplateLiteralParser(["/id/", DzenChannelId]).pipe(
    S.decodeTo(
      DzenChannelById,
      T.transform({
        decode: ([, id]) => ({ by: "id", id }),
        encode: ({ id }) => ["/id/", id],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("DzenChannelFromPath", { description: "Reads and prints the two ways a Dzen path names a channel." })
);

declare namespace DzenChannelFromPath {
  export type Encoded = `/${DzenName.Encoded}` | `/id/${DzenChannelId.Encoded}`;
}

/**
 * **Example** (Read a Dzen channel by its identifier)
 *
 * ```ts import.meta.vitest name="Read a Dzen channel by its identifier"
 * import { DzenCollection } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const listing = S.decodeOption(DzenCollection)({ kind: "collection", channel: "/id/5f1e8a2b3c4d5e6f7a8b9c0d" })
 * O.map(listing, ({ channel }) => channel.by) // => O.some("id")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DzenCollection extends S.Opaque<
  DzenCollection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), channel: DzenChannelFromPath }).pipe(
    $I.annoteSchema("DzenCollection", { description: "Every publication of one Dzen channel." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace DzenCollection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly channel: DzenChannelFromPath.Encoded;
    readonly kind: "collection";
  }
}

const DzenTarget = S.Union([DzenCollection]).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("DzenTarget", { description: "What a Dzen URL denotes, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type DzenTarget = typeof DzenTarget.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace DzenTarget {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = DzenCollection.Encoded;
}

const DzenTargetFromRoute = S.Union([
  S.TemplateLiteralParser([S.toEncoded(DzenChannelFromPath)]).pipe(
    S.decodeTo(
      DzenCollection,
      T.transform({
        decode: ([channel]) => ({ kind: "collection", channel }),
        encode: ({ channel }) => [channel],
      })
    )
  ),
]).pipe(
  $I.annoteSchema("DzenTargetFromRoute", { description: "Reads and prints Dzen targets as site-relative routes." })
);

declare namespace DzenTargetFromRoute {
  export type Encoded = `${DzenChannelFromPath.Encoded}`;
}

/**
 * **Example** (Store an X status as a site route)
 *
 * ```ts import.meta.vitest name="Store an X status as a site route"
 * import { XLocator, XPost } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const status = XLocator.make({ target: XPost.make({ handle: "jack", id: "20" }) })
 * S.encodeOption(XLocator)(status) // => O.some({ platform: "x", target: "/jack/status/20" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class XLocator extends S.Opaque<XLocator, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("x"), target: XTargetFromRoute }).pipe(
    $I.annoteSchema("XLocator", { description: "An X target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace XLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "x";
    readonly target: XTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Print a YouTube watch URL)
 *
 * ```ts import.meta.vitest name="Print a YouTube watch URL"
 * import { LocatorFromUrl, YouTubeLocator, YouTubeVideo } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const video = YouTubeLocator.make({ target: YouTubeVideo.make({ id: "dQw4w9WgXcQ" }) })
 * S.encodeOption(LocatorFromUrl)(video) // => O.some("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YouTubeLocator extends S.Opaque<
  YouTubeLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("youtube"), target: YouTubeTargetFromRoute }).pipe(
    $I.annoteSchema("YouTubeLocator", { description: "A YouTube target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace YouTubeLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "youtube";
    readonly target: YouTubeTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Accept a RedGifs clip as a locator)
 *
 * ```ts import.meta.vitest name="Accept a RedGifs clip as a locator"
 * import { Locator, RedGifsClip, RedGifsLocator } from "@/core/locator"
 *
 * const clip = RedGifsLocator.make({ target: RedGifsClip.make({ id: "gleamingwarmhawk" }) })
 * Locator.guards.redgifs(clip) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedGifsLocator extends S.Opaque<
  RedGifsLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("redgifs"), target: RedGifsTargetFromRoute }).pipe(
    $I.annoteSchema("RedGifsLocator", { description: "A RedGifs target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedGifsLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "redgifs";
    readonly target: RedGifsTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Print the canonical URL of a Facebook photo)
 *
 * ```ts import.meta.vitest name="Print the canonical URL of a Facebook photo"
 * import { FacebookLocator, FacebookPost, LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = FacebookLocator.make({ target: FacebookPost.make({ form: "photo", id: "10150" }) })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.facebook.com/photo?fbid=10150")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FacebookLocator extends S.Opaque<
  FacebookLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: S.tag("facebook"),
    target: FacebookTargetFromRoute,
  }).pipe($I.annoteSchema("FacebookLocator", { description: "A Facebook target paired with its platform tag." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FacebookLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "facebook";
    readonly target: FacebookTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Admit a Fansly post into the locator union)
 *
 * ```ts import.meta.vitest name="Admit a Fansly post into the locator union"
 * import { FanslyLocator, FanslyPost, Locator } from "@/core/locator"
 *
 * const locator = FanslyLocator.make({ target: FanslyPost.make({ id: "512345678901234567" }) })
 * Locator.guards.fansly(locator) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FanslyLocator extends S.Opaque<
  FanslyLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("fansly"), target: FanslyTargetFromRoute }).pipe(
    $I.annoteSchema("FanslyLocator", { description: "A Fansly target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FanslyLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "fansly";
    readonly target: FanslyTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Decode an Instagram highlight route)
 *
 * ```ts import.meta.vitest name="Decode an Instagram highlight route"
 * import { InstagramLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const kind = S.decodeOption(InstagramLocator)({
 *   platform: "instagram",
 *   target: "/stories/highlights/17890000000000000",
 * }).pipe(O.map((locator) => locator.target.kind))
 * kind // => O.some("highlight")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstagramLocator extends S.Opaque<
  InstagramLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: S.tag("instagram"),
    target: InstagramTargetFromRoute,
  }).pipe($I.annoteSchema("InstagramLocator", { description: "An Instagram target paired with its platform tag." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "instagram";
    readonly target: InstagramTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Store an OnlyFans post as its route)
 *
 * ```ts import.meta.vitest name="Store an OnlyFans post as its route"
 * import { OnlyFansLocator, OnlyFansPost } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = OnlyFansLocator.make({ target: OnlyFansPost.make({ user: "example", id: "42" }) })
 * S.encodeOption(OnlyFansLocator)(locator) // => O.some({ platform: "onlyfans", target: "/42/example" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class OnlyFansLocator extends S.Opaque<
  OnlyFansLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: S.tag("onlyfans"),
    target: OnlyFansTargetFromRoute,
  }).pipe($I.annoteSchema("OnlyFansLocator", { description: "An OnlyFans target paired with its platform tag." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace OnlyFansLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "onlyfans";
    readonly target: OnlyFansTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Drop the slug from a Pinterest pin route)
 *
 * ```ts import.meta.vitest name="Drop the slug from a Pinterest pin route"
 * import { PinterestLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const route = S.decodeOption(PinterestLocator)({ platform: "pinterest", target: "/pin/cozy-cabin--998877" }).pipe(
 *   O.flatMap(S.encodeOption(PinterestLocator))
 * )
 * route // => O.some({ platform: "pinterest", target: "/pin/998877" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PinterestLocator extends S.Opaque<
  PinterestLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: S.tag("pinterest"),
    target: PinterestTargetFromRoute,
  }).pipe($I.annoteSchema("PinterestLocator", { description: "A Pinterest target paired with its platform tag." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PinterestLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "pinterest";
    readonly target: PinterestTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Point at a Snapchat spotlight listing)
 *
 * ```ts import.meta.vitest name="Point at a Snapchat spotlight listing"
 * import { LocatorFromUrl, SnapchatCollection, SnapchatLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = SnapchatLocator.make({
 *   target: SnapchatCollection.make({ user: "example", tab: "spotlight" }),
 * })
 * S.encodeOption(LocatorFromUrl)(locator) // => O.some("https://www.snapchat.com/@example/spotlights")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SnapchatLocator extends S.Opaque<
  SnapchatLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    platform: S.tag("snapchat"),
    target: SnapchatTargetFromRoute,
  }).pipe($I.annoteSchema("SnapchatLocator", { description: "A Snapchat target paired with its platform tag." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SnapchatLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "snapchat";
    readonly target: SnapchatTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Lowercase a Threads handle from its route)
 *
 * ```ts import.meta.vitest name="Lowercase a Threads handle from its route"
 * import { ThreadsLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const user = S.decodeOption(ThreadsLocator)({ platform: "threads", target: "/@Zuck/media" }).pipe(
 *   O.map((locator) => locator.target.user)
 * )
 * user // => O.some("zuck")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ThreadsLocator extends S.Opaque<
  ThreadsLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("threads"), target: ThreadsTargetFromRoute }).pipe(
    $I.annoteSchema("ThreadsLocator", { description: "A Threads target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ThreadsLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "threads";
    readonly target: ThreadsTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Group TikTok with other short-video sites)
 *
 * ```ts import.meta.vitest name="Group TikTok with other short-video sites"
 * import { Locator, TikTokLocator, TikTokTarget } from "@/core/locator"
 *
 * const locator = TikTokLocator.make({ target: TikTokTarget.cases.collection.make({ user: "example" }) })
 * const shortVideo = Locator.isAnyOf(["tiktok", "instagram", "snapchat"])
 * shortVideo(locator) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TikTokLocator extends S.Opaque<
  TikTokLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("tiktok"), target: TikTokTargetFromRoute }).pipe(
    $I.annoteSchema("TikTokLocator", { description: "A TikTok target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace TikTokLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "tiktok";
    readonly target: TikTokTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Fold a VSCO images route into the gallery)
 *
 * ```ts import.meta.vitest name="Fold a VSCO images route into the gallery"
 * import { VscoLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const route = S.decodeOption(VscoLocator)({ platform: "vsco", target: "/example/images" }).pipe(
 *   O.flatMap(S.encodeOption(VscoLocator))
 * )
 * route // => O.some({ platform: "vsco", target: "/example/gallery" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class VscoLocator extends S.Opaque<
  VscoLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("vsco"), target: VscoTargetFromRoute }).pipe(
    $I.annoteSchema("VscoLocator", { description: "A VSCO target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace VscoLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "vsco";
    readonly target: VscoTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Shorten a Reddit comment thread route)
 *
 * ```ts import.meta.vitest name="Shorten a Reddit comment thread route"
 * import { RedditLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const route = S.decodeOption(RedditLocator)({ platform: "reddit", target: "/r/pics/comments/abc123/a_title" }).pipe(
 *   O.flatMap(S.encodeOption(RedditLocator))
 * )
 * route // => O.some({ platform: "reddit", target: "/comments/abc123" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RedditLocator extends S.Opaque<
  RedditLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("reddit"), target: RedditTargetFromRoute }).pipe(
    $I.annoteSchema("RedditLocator", { description: "A Reddit target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RedditLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "reddit";
    readonly target: RedditTargetFromRoute.Encoded;
  }
}

/**
 * **Example** (Name a Dzen channel by its identifier)
 *
 * ```ts import.meta.vitest name="Name a Dzen channel by its identifier"
 * import { DzenLocator } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const by = S.decodeOption(DzenLocator)({ platform: "dzen", target: "/id/5a1b2c3d4e5f60718293a4b5" }).pipe(
 *   O.map((locator) => locator.target.channel.by)
 * )
 * by // => O.some("id")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DzenLocator extends S.Opaque<
  DzenLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ platform: S.tag("dzen"), target: DzenTargetFromRoute }).pipe(
    $I.annoteSchema("DzenLocator", { description: "A Dzen target paired with its platform tag." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace DzenLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly platform: "dzen";
    readonly target: DzenTargetFromRoute.Encoded;
  }
}

/**
 * **Details**
 *
 * The encoded side keeps `target` as a site-relative route such as
 * `/jack/status/20`, so a locator stores compactly without a host.
 *
 * **Example** (Dispatch on the platform of a locator)
 *
 * ```ts import.meta.vitest name="Dispatch on the platform of a locator"
 * import { Locator, XTarget } from "@/core/locator"
 *
 * const locator = Locator.cases.x.make({
 *   target: XTarget.cases.post.make({ handle: "jack", id: "20" }),
 * })
 * const site = Locator.matchOrElse(locator, {
 *   x: () => "X",
 * }, () => "another site")
 * site // => "X"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Locator = Platform.mapMembers(() =>
  Tuple.make(
    XLocator,
    YouTubeLocator,
    RedGifsLocator,
    FacebookLocator,
    FanslyLocator,
    InstagramLocator,
    OnlyFansLocator,
    PinterestLocator,
    SnapchatLocator,
    ThreadsLocator,
    TikTokLocator,
    VscoLocator,
    RedditLocator,
    DzenLocator
  )
).pipe(
  S.toTaggedUnion("platform"),
  $I.annoteSchema("Locator", { description: "What a supported URL denotes, discriminated by `platform`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Locator = typeof Locator.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Locator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded =
    | XLocator.Encoded
    | YouTubeLocator.Encoded
    | RedGifsLocator.Encoded
    | FacebookLocator.Encoded
    | FanslyLocator.Encoded
    | InstagramLocator.Encoded
    | OnlyFansLocator.Encoded
    | PinterestLocator.Encoded
    | SnapchatLocator.Encoded
    | ThreadsLocator.Encoded
    | TikTokLocator.Encoded
    | VscoLocator.Encoded
    | RedditLocator.Encoded
    | DzenLocator.Encoded;
}

const Host = S.String.check(
  S.isPattern(
    /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/,
    $I.annote("HostPattern", {
      title: "Host name",
      description: "Lowercase DNS labels joined by periods.",
      message: "Expected a lowercase host name.",
    })
  )
).pipe($I.annoteSchema("Host", { description: "Lowercase host name without a port." }));

declare namespace Host {
  export type Encoded = string;
}

class Site extends S.Opaque<Site, { readonly brand: unique symbol }>()(
  S.Struct({
    hosts: S.NonEmptyArray(Host).annotateKey({
      description: "Host printed in canonical URLs first, followed by every other accepted host.",
    }),
    routedQuery: S.Array(S.NonEmptyString).pipe(
      S.annotateKey({ description: "Query keys that select a target; every other key is dropped." }),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("Site", { description: "How one platform's URLs reduce to a site-relative route." }))
) {}

const sites: Readonly<Record<Platform, Site>> = {
  x: Site.make({ hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"] }),
  youtube: Site.make({
    hosts: ["www.youtube.com", "youtube.com", "m.youtube.com", "music.youtube.com"],
    routedQuery: ["v"],
  }),
  redgifs: Site.make({ hosts: ["www.redgifs.com", "redgifs.com", "v3.redgifs.com"] }),
  facebook: Site.make({
    hosts: [
      "www.facebook.com",
      "facebook.com",
      "m.facebook.com",
      "mbasic.facebook.com",
      "web.facebook.com",
      "fb.com",
      "www.fb.com",
    ],
    routedQuery: ["id", "fbid", "v"],
  }),
  fansly: Site.make({ hosts: ["fansly.com", "www.fansly.com"] }),
  instagram: Site.make({ hosts: ["www.instagram.com", "instagram.com"] }),
  onlyfans: Site.make({ hosts: ["onlyfans.com", "www.onlyfans.com"] }),
  pinterest: Site.make({
    hosts: [
      "www.pinterest.com",
      "pinterest.com",
      "www.pinterest.co.uk",
      "pinterest.co.uk",
      "uk.pinterest.com",
      "www.pinterest.ca",
      "www.pinterest.com.au",
      "www.pinterest.de",
      "www.pinterest.fr",
      "www.pinterest.es",
      "www.pinterest.it",
      "www.pinterest.com.mx",
      "www.pinterest.jp",
    ],
  }),
  snapchat: Site.make({ hosts: ["www.snapchat.com", "snapchat.com"] }),
  threads: Site.make({ hosts: ["www.threads.com", "threads.com", "www.threads.net", "threads.net"] }),
  tiktok: Site.make({ hosts: ["www.tiktok.com", "tiktok.com", "m.tiktok.com"] }),
  vsco: Site.make({ hosts: ["vsco.co", "www.vsco.co"] }),
  reddit: Site.make({
    hosts: ["www.reddit.com", "reddit.com", "old.reddit.com", "new.reddit.com", "sh.reddit.com", "np.reddit.com"],
  }),
  dzen: Site.make({ hosts: ["dzen.ru", "www.dzen.ru"] }),
};

const platformByHost = HashMap.fromIterable(
  A.flatMap(R.toEntries(sites), ([platform, site]) => A.map(site.hosts, (host) => Tuple.make(host, platform)))
);

const WebUrlProtocol = LiteralKit(["https:", "http:"]).pipe(
  $I.annoteSchema("WebUrlProtocol", {
    description: "Protocol of a URL a browser fetches over HTTP, as `URL` spells it.",
  })
);

const WebUrl = S.URLFromString.check(
  S.makeFilter(
    P.Struct({
      protocol: S.is(WebUrlProtocol),
      username: Str.isEmpty,
      password: Str.isEmpty,
      port: Str.isEmpty,
    }),
    $I.annote("PlainWebUrl", {
      title: "Plain web URL",
      description: "An HTTP or HTTPS URL on the default port with no embedded credentials.",
      message: "Expected an http(s) URL without credentials or an explicit port.",
    })
  )
).pipe(
  $I.annoteSchema("WebUrl", {
    description: "Reads URL text as a plain HTTP or HTTPS URL and prints it back as text.",
  })
);

declare namespace WebUrl {
  export type Encoded = string;
}

const routeOf = (url: URL, routedQuery: ReadonlyArray<string>): string => {
  const params = UrlParams.fromInput(url.searchParams);
  const query = A.getSomes(
    A.map(routedQuery, (key) => O.map(UrlParams.getFirst(params, key), (value) => `${key}=${value}`))
  );
  const path = Str.replace(/\/+$/, "")(url.pathname);
  return A.match(query, {
    onEmpty: () => path,
    onNonEmpty: (pairs) => `${path}?${A.join(pairs, "&")}`,
  });
};

const SiteRoute = S.Struct({ platform: Platform, target: S.String }).pipe(
  $I.annoteSchema("SiteRoute", { description: "A platform and the site-relative route left after URL reduction." })
);

declare namespace SiteRoute {
  export interface Encoded {
    readonly platform: Platform.Encoded;
    readonly target: string;
  }
}

/**
 * **Details**
 *
 * Decoding lowercases the host, drops a trailing slash, the fragment and every
 * query key the site does not route on, then reads the remaining route. An
 * account name is lowercased, because every site but Dzen matches names
 * without regard to case; post identifiers keep theirs.
 * Encoding prints the site's first host and the first route that fits, so
 * decoding a URL and encoding the result yields its canonical form.
 *
 * **Example** (Canonicalize a legacy X link)
 *
 * ```ts import.meta.vitest name="Canonicalize a legacy X link"
 * import { LocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const canonical = S.decodeUnknownOption(LocatorFromUrl)("https://mobile.twitter.com/jack/status/20/?s=20").pipe(
 *   O.flatMap(S.encodeOption(LocatorFromUrl))
 * )
 * canonical // => O.some("https://x.com/jack/status/20")
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const LocatorFromUrl = WebUrl.pipe(
  S.decodeTo(
    SiteRoute,
    T.transformEffect({
      decode: (url, options) =>
        pipe(
          HashMap.get(platformByHost, url.hostname),
          O.map((platform) => ({
            platform,
            target: routeOf(url, sites[platform].routedQuery),
          })),
          Effect.fromOption,
          Effect.mapError(
            () => new SchemaIssue.InvalidValue({ expected: "a URL on a supported site" }, url.href, options)
          )
        ),
      encode: ({ platform, target }) =>
        Effect.succeed(new URL(`https://${A.headNonEmpty(sites[platform].hosts)}${target}`)),
    })
  ),
  S.decodeTo(Locator),
  $I.annoteSchema("LocatorFromUrl", {
    description: "Reads any accepted URL as a locator and prints its canonical URL.",
  })
);

type LocatorFromUrl = typeof LocatorFromUrl.Type;

declare namespace LocatorFromUrl {
  export type Encoded = WebUrl.Encoded;
}

type Denoting<Site, Kind extends string> = Site extends {
  readonly target: infer Target;
}
  ? [Extract<Target, { readonly kind: Kind }>] extends [never]
    ? never
    : Site & { readonly target: Extract<Target, { readonly kind: Kind }> }
  : never;

/**
 * A locator that denotes one post, on any site that has post URLs.
 *
 * @category type-level
 * @since 0.0.0
 */
export type PostLocator = Denoting<Locator, "post">;

/**
 * A locator that denotes an account's own listing of posts.
 *
 * @category type-level
 * @since 0.0.0
 */
export type CollectionLocator = Denoting<Locator, "collection">;

const denotesPost = (locator: Locator): locator is PostLocator => TargetKind.is.post(locator.target.kind);
const denotesCollection = (locator: Locator): locator is CollectionLocator =>
  TargetKind.is.collection(locator.target.kind);

const postOnly = $I.annote("DenotesPost", {
  title: "Denotes a post",
  description: "The locator names a single post, never a listing of them.",
  message: "Expected the URL of a single post.",
});

const collectionOnly = $I.annote("DenotesCollection", {
  title: "Denotes a collection",
  description: "The locator names an account's listing, never a single post.",
  message: "Expected the URL of an account, not of a single post.",
});

/**
 * **Details**
 *
 * `Locator` discriminates the platform first and the kind of target second,
 * because that is the order a site service is chosen in. This is the same
 * union read in the other order: every member whose target is a post. It is
 * a refinement of `Locator`, so its values are locators and print as URLs
 * without conversion.
 *
 * **Example** (Narrow a locator to a post)
 *
 * ```ts import.meta.vitest name="Narrow a locator to a post"
 * import { Locator, PostLocator, XTarget } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * const status = Locator.cases.x.make({ target: XTarget.cases.post.make({ handle: "jack", id: "20" }) })
 * const timeline = Locator.cases.x.make({ target: XTarget.cases.collection.make({ handle: "jack", tab: "media" }) })
 * O.isSome(PostLocator.makeOption(status)) // => true
 * O.isSome(PostLocator.makeOption(timeline)) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PostLocator = Locator.pipe(
  S.refine(denotesPost, postOnly),
  $I.annoteSchema("PostLocator", { description: "A locator whose target is one post." })
);

/**
 * **Example** (Narrow a locator to an account listing)
 *
 * ```ts import.meta.vitest name="Narrow a locator to an account listing"
 * import { CollectionLocator, Locator, XTarget } from "@/core/locator"
 * import * as O from "effect/Option"
 *
 * const timeline = Locator.cases.x.make({ target: XTarget.cases.collection.make({ handle: "jack", tab: "media" }) })
 * O.isSome(CollectionLocator.makeOption(timeline)) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CollectionLocator = Locator.pipe(
  S.refine(denotesCollection, collectionOnly),
  $I.annoteSchema("CollectionLocator", { description: "A locator whose target is an account's listing of posts." })
);

/**
 * **Example** (Refuse a listing where a post is required)
 *
 * ```ts import.meta.vitest name="Refuse a listing where a post is required"
 * import { PostLocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeUnknownOption(PostLocatorFromUrl)
 * O.isSome(read("https://x.com/jack/status/20")) // => true
 * O.isSome(read("https://x.com/jack")) // => false
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const PostLocatorFromUrl = LocatorFromUrl.pipe(
  S.refine(denotesPost, postOnly),
  $I.annoteSchema("PostLocatorFromUrl", { description: "Reads and prints a post locator as its canonical URL." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PostLocatorFromUrl {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = WebUrl.Encoded;
}

/**
 * **Example** (Refuse a post where an account is required)
 *
 * ```ts import.meta.vitest name="Refuse a post where an account is required"
 * import { CollectionLocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const read = S.decodeUnknownOption(CollectionLocatorFromUrl)
 * O.isSome(read("https://x.com/jack")) // => true
 * O.isSome(read("https://x.com/jack/status/20")) // => false
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const CollectionLocatorFromUrl = LocatorFromUrl.pipe(
  S.refine(denotesCollection, collectionOnly),
  $I.annoteSchema("CollectionLocatorFromUrl", {
    description: "Reads and prints a collection locator as its canonical URL.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace CollectionLocatorFromUrl {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = WebUrl.Encoded;
}

class UnrecognizedUrl extends S.TaggedError<
  UnrecognizedUrl,
  {
    readonly brand: unique symbol;
  }
>($I`UnrecognizedUrl`)(
  "UnrecognizedUrl",
  { input: S.String, reason: S.String },
  $I.annoteError<UnrecognizedUrl>("UnrecognizedUrl", {
    description: "The text is not a URL that any supported site routes to a target.",
  })
) {}

const decodeLocator = S.decodeUnknownEffect(LocatorFromUrl);

/**
 * Reads pasted text as a locator at the boundary where a user or a saved
 * inventory supplies a URL.
 *
 * **Example** (Locate a YouTube short)
 *
 * ```ts import.meta.vitest name="Locate a YouTube short"
 * import { locate } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const locator = Effect.runSync(locate("https://youtube.com/shorts/dQw4w9WgXcQ"))
 * locator.platform // => "youtube"
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const locate = Effect.fn("Locator.locate")(function* (input: string) {
  return yield* decodeLocator(input).pipe(
    Effect.mapError((issue) =>
      UnrecognizedUrl.make({
        input,
        reason: issue.message,
      })
    )
  );
});

/**
 * Names the listing a locator belongs to, so any saved item can reopen the
 * mapper for its owner.
 *
 * **Details**
 *
 * A post that does not name its owner in the URL, such as a YouTube video or
 * a RedGifs clip, yields `O.none()`; only a traversal can attribute it.
 *
 * **Example** (Find the account behind an X status)
 *
 * ```ts import.meta.vitest name="Find the account behind an X status"
 * import { LocatorFromUrl, landing } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const home = S.decodeUnknownOption(LocatorFromUrl)("https://x.com/jack/status/20").pipe(
 *   O.flatMap(landing),
 *   O.flatMap(S.encodeOption(LocatorFromUrl))
 * )
 * home // => O.some("https://x.com/jack")
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const landing: (locator: Locator) => O.Option<CollectionLocator> = flow(
  Locator.match({
    x: ({ target }) =>
      Locator.cases.x.makeOption({
        target: XCollection.make({
          handle: target.handle,
          tab: "tweets",
        }),
      }),
    youtube: ({ target }) =>
      pipe(
        O.liftPredicate(target, YouTubeTarget.guards.collection),
        O.flatMap(({ channel }) =>
          Locator.cases.youtube.makeOption({
            target: YouTubeCollection.make({
              channel,
              tab: "home",
            }),
          })
        )
      ),
    redgifs: (locator) => O.liftPredicate(locator, ({ target }) => RedGifsTarget.guards.collection(target)),
    facebook: ({ target }) =>
      pipe(
        O.liftPredicate(target, FacebookTarget.guards.collection),
        O.flatMap(({ page }) =>
          Locator.cases.facebook.makeOption({
            target: FacebookCollection.make({
              page,
              tab: "posts",
            }),
          })
        )
      ),
    fansly: (locator) => O.liftPredicate(locator, ({ target }) => FanslyTarget.guards.collection(target)),
    instagram: ({ target }) =>
      pipe(
        O.liftPredicate(target, InstagramTarget.isAnyOf(["collection", "stories"])),
        O.flatMap(({ user }) =>
          Locator.cases.instagram.makeOption({
            target: InstagramCollection.make({
              user,
              tab: "posts",
            }),
          })
        )
      ),
    onlyfans: ({ target }) =>
      Locator.cases.onlyfans.makeOption({ target: OnlyFansCollection.make({ user: target.user }) }),
    pinterest: (locator) => O.liftPredicate(locator, ({ target }) => PinterestTarget.guards.collection(target)),
    snapchat: ({ target }) =>
      Locator.cases.snapchat.makeOption({
        target: SnapchatCollection.make({
          user: target.user,
          tab: "profile",
        }),
      }),
    threads: ({ target }) =>
      Locator.cases.threads.makeOption({
        target: ThreadsCollection.make({
          user: target.user,
          tab: "posts",
        }),
      }),
    tiktok: ({ target }) => Locator.cases.tiktok.makeOption({ target: TikTokCollection.make({ user: target.user }) }),
    vsco: ({ target }) => Locator.cases.vsco.makeOption({ target: VscoCollection.make({ user: target.user }) }),
    reddit: ({ target }) =>
      pipe(
        O.liftPredicate(target, RedditTarget.guards.collection),
        O.flatMap(({ user }) =>
          Locator.cases.reddit.makeOption({
            target: RedditCollection.make({
              user,
              tab: "overview",
            }),
          })
        )
      ),
    dzen: (locator) => O.some(locator),
  }),
  O.filter(denotesCollection)
);

const namedOwner = (handle: string): O.Option<AccountReference.Encoded> => O.some({ by: "handle", handle });

const keyedOwner = (id: string): O.Option<AccountReference.Encoded> => O.some({ by: "id", id });

const userOwner = ({ user }: { readonly user: string }): O.Option<AccountReference.Encoded> => namedOwner(user);

const nameOrIdOwner = Match.type<typeof FacebookPageFromPath.Type | typeof DzenChannelFromPath.Type>().pipe(
  Match.discriminatorsExhaustive("by")({
    name: ({ name }) => namedOwner(name),
    id: ({ id }) => keyedOwner(id),
  })
);

/**
 * The account a listing or post URL belongs to, as the encoded reference a
 * payload would carry: by id where the URL keys the account by id, by handle
 * otherwise.
 *
 * **Details**
 *
 * An Instagram highlight and a YouTube channel reached by a legacy `/user/` or
 * `/c/` path name no account the lab can key, so they yield `O.none()`, as
 * does a RedGifs clip or other post that does not name its author.
 *
 * **Example** (Find the account behind a Facebook profile URL)
 *
 * ```ts import.meta.vitest name="Find the account behind a Facebook profile URL"
 * import { LocatorFromUrl, owner } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const profile = S.decodeUnknownOption(LocatorFromUrl)("https://www.facebook.com/profile.php?id=100")
 * O.flatMap(profile, owner) // => O.some({ by: "id", id: "100" })
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const owner: (locator: Locator) => O.Option<AccountReference.Encoded> = flow(
  landing,
  O.flatMap(
    Locator.match({
      x: ({ target }) => namedOwner(target.handle),
      youtube: ({ target }) =>
        pipe(
          O.liftPredicate(target, YouTubeTarget.guards.collection),
          O.flatMap(({ channel }) =>
            Match.value(channel).pipe(
              Match.discriminatorsExhaustive("by")({
                handle: ({ handle }) => namedOwner(handle),
                id: ({ id }) => keyedOwner(id),
                user: () => O.none(),
                custom: () => O.none(),
              })
            )
          )
        ),
      redgifs: ({ target }) => O.flatMap(O.liftPredicate(target, RedGifsTarget.guards.collection), userOwner),
      facebook: ({ target }) =>
        O.flatMap(O.liftPredicate(target, FacebookTarget.guards.collection), ({ page }) => nameOrIdOwner(page)),
      fansly: ({ target }) => O.flatMap(O.liftPredicate(target, FanslyTarget.guards.collection), userOwner),
      instagram: ({ target }) => O.flatMap(O.liftPredicate(target, InstagramTarget.guards.collection), userOwner),
      onlyfans: ({ target }) => namedOwner(target.user),
      pinterest: ({ target }) => O.flatMap(O.liftPredicate(target, PinterestTarget.guards.collection), userOwner),
      snapchat: ({ target }) => namedOwner(target.user),
      threads: ({ target }) => namedOwner(target.user),
      tiktok: ({ target }) => namedOwner(target.user),
      vsco: ({ target }) => namedOwner(target.user),
      reddit: ({ target }) => O.flatMap(O.liftPredicate(target, RedditTarget.guards.collection), userOwner),
      dzen: ({ target }) => nameOrIdOwner(target.channel),
    })
  )
);

const MediaCount = S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
  $I.annoteSchema("MediaCount", { description: "Number of media files of one format in a post." })
);

declare namespace MediaCount {
  export type Encoded = number;
}

const absentField = <Schema extends S.Top>(schema: Schema, description: string) =>
  schema.pipe(S.annotateKey({ description }), S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone));

/**
 * A described key that reads as `None` when the key is missing or not given.
 *
 * **Example** (Read a missing key as none)
 *
 * ```ts import.meta.vitest name="Read a missing key as none"
 * import { absentKey } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const Shown = S.Struct({ caption: absentKey(S.String, "The text under the picture.") })
 * O.isNone(S.decodeUnknownSync(Shown)({}).caption) // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const absentKey: {
  (description: string): <Schema extends S.Top>(schema: Schema) => ReturnType<typeof absentField<Schema>>;
  <Schema extends S.Top>(schema: Schema, description: string): ReturnType<typeof absentField<Schema>>;
} = dual(2, absentField);

/**
 * A described boolean key that is `false` when the key is missing or not given.
 *
 * **Example** (Read a missing flag as false)
 *
 * ```ts import.meta.vitest name="Read a missing flag as false"
 * import { flag } from "@/core/locator"
 * import * as S from "effect/Schema"
 *
 * const Shown = S.Struct({ pinned: flag("Whether the post is pinned.") })
 * S.decodeUnknownSync(Shown)({}).pinned // => false
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const flag = (description: string) =>
  S.Boolean.pipe(
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed(false)),
    S.withConstructorDefault(Effect.succeed(false))
  );

const counter = (description: string) =>
  MediaCount.pipe(
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed(0)),
    S.withConstructorDefault(Effect.succeed(0))
  );

/**
 * **Details**
 *
 * `source` is the item's identity: its encoded form is the canonical post URL,
 * which also carries the platform, the post identifier and, where the site
 * prints one, the author. `locked` counts the media a paywall withholds, so
 * `images + videos - locked` is what a download can fetch. A stored item
 * holds no media URL, because sites sign those and they expire.
 *
 * **Example** (Record a mapped video)
 *
 * ```ts import.meta.vitest name="Record a mapped video"
 * import { Locator, MappedItem, PostLocator, YouTubeTarget } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const item = MappedItem.make({
 *   source: PostLocator.make(
 *     Locator.cases.youtube.make({ target: YouTubeTarget.cases.post.make({ id: "dQw4w9WgXcQ" }) })
 *   ),
 *   videos: 1,
 * })
 * const stored = O.map(S.encodeOption(MappedItem)(item), ({ source }) => source)
 * stored // => O.some("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
 * MappedItem.fetchable(item) // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MappedItem extends S.Opaque<
  MappedItem,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    source: PostLocatorFromUrl,
    images: counter("Still images in the post."),
    videos: counter("Videos in the post."),
    locked: counter("Media of the post a paywall withholds from the viewer."),
    pinned: flag("Whether the listing shows the post out of order, above newer ones."),
    publishedAt: absentKey(S.DateTimeUtcFromMillis, "Publication instant, when the site reports one."),
  }).pipe($I.annoteSchema("MappedItem", { description: "One post discovered while traversing a listing." }))
) {
  static readonly fetchable = ({ images, videos, locked }: MappedItem): number => Num.max(0, images + videos - locked);
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace MappedItem {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly images?: MediaCount.Encoded;
    readonly locked?: MediaCount.Encoded;
    readonly pinned?: boolean;
    readonly publishedAt?: number;
    readonly source: PostLocatorFromUrl.Encoded;
    readonly videos?: MediaCount.Encoded;
  }
}

/**
 * **Example** (Carry a site's resume token)
 *
 * ```ts import.meta.vitest name="Carry a site's resume token"
 * import { Cursor } from "@/core/locator"
 * import * as S from "effect/Schema"
 *
 * S.is(Cursor)("QVFEa2x") // => true
 * S.is(Cursor)("") // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Cursor = S.NonEmptyString.pipe(
  S.brand("Cursor"),
  $I.annoteSchema("Cursor", {
    description: "Token a site hands out to continue a listing after the page that carried it.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Cursor = typeof Cursor.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Cursor {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = string;
}

/**
 * **Details**
 *
 * A page is the unit a site answers in and the unit a traversal is stored in:
 * one write per page, and `next` is where a later run resumes. An `aside`
 * page is a list the site shows beside the timeline, such as pinned posts: its
 * items are kept, and neither its end nor its already-known items say
 * anything about how far the timeline has been read.
 *
 * **Example** (Wrap one item as a page)
 *
 * ```ts import.meta.vitest name="Wrap one item as a page"
 * import { Locator, MappedItem, Page, PostLocator, RedGifsTarget } from "@/core/locator"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 *
 * const source = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const page = Page.of(MappedItem.make({ source, videos: 1 }))
 * A.length(page.items) // => 1
 * O.isNone(page.next) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Page extends S.Opaque<
  Page,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    items: S.Array(MappedItem).pipe(
      S.annotateKey({ description: "Posts of this page in the order the site lists them." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
    next: absentKey(Cursor, "Where the listing continues, when the site hands out a token."),
    aside: flag("Whether the page belongs to a side list such as pinned posts."),
  }).pipe($I.annoteSchema("Page", { description: "One answer of a site while a listing is traversed." }))
) {
  static readonly of = (item: MappedItem): Page => Page.make({ items: [item] });
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Page {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly aside?: boolean;
    readonly items?: ReadonlyArray<MappedItem.Encoded>;
    readonly next?: Cursor.Encoded;
  }
}

/**
 * **Example** (Recover from a refused traversal)
 *
 * ```ts import.meta.vitest name="Recover from a refused traversal"
 * import { AuthRequired } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(AuthRequired.make({ platform: "instagram" })).pipe(
 *   Effect.catchTag("AuthRequired", ({ platform }) => Effect.succeed(`sign in to ${platform}`))
 * )
 * Effect.runSync(outcome) // => "sign in to instagram"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AuthRequired extends S.TaggedError<
  AuthRequired,
  {
    readonly brand: unique symbol;
  }
>($I`AuthRequired`)(
  "AuthRequired",
  { platform: Platform },
  $I.annoteError<AuthRequired>("AuthRequired", {
    description: "The site refused the traversal until the user signs in.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AuthRequired {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "AuthRequired";
    readonly platform: Platform.Encoded;
  }
}

const isWaitMillis = S.is(S.Natural);

const survivesWire = S.makeFilter(
  (wait: Duration.Duration) => {
    const millis = Duration.toMillis(wait);
    return isWaitMillis(millis) && Duration.equals(Duration.millis(millis), wait);
  },
  $I.annote("WholeMillisecondWait", {
    title: "Whole-millisecond wait",
    description: "A finite, non-negative wait that is a safe whole number of milliseconds.",
    message: "Expected a wait of a whole, non-negative number of milliseconds.",
  })
);

/**
 * **Details**
 *
 * The stored form is a whole number of milliseconds, so the decoded wait is
 * held to exactly what that form carries: finite, non-negative and with no
 * fraction of a millisecond. A wait outside that range is refused rather than
 * rounded on its way to storage.
 *
 * **Example** (Keep a header wait only when it can be stored)
 *
 * ```ts import.meta.vitest name="Keep a header wait only when it can be stored"
 * import { RetryWait } from "@/core/locator"
 * import * as Duration from "effect/Duration"
 * import * as S from "effect/Schema"
 *
 * const storable = S.is(RetryWait)
 * const kept = [storable(Duration.seconds(30)), storable(Duration.seconds(-3)), storable(Duration.nanos(1n))]
 * kept // => [true, false, false]
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RetryWait = S.Natural.pipe(
  S.decodeTo(S.Duration.check(survivesWire), T.durationFromMillis),
  $I.annoteSchema("RetryWait", {
    description: "A wait a site asked for, carried as a whole number of milliseconds.",
    toCodecArbitrary: (): SchemaAST.Link => S.link<Duration.Duration>()(S.Natural, T.durationFromMillis),
  })
);

const thousand = BigDecimal.fromNumberUnsafe(1000);

/**
 * **Details**
 *
 * A `Retry-After` header names seconds and may carry a fraction. The wait is
 * rounded up to the next whole millisecond, so it is never shorter than the
 * site asked for, and the arithmetic is decimal, so `1.1` stays 1100 ms.
 *
 * **Example** (Read a fractional Retry-After header)
 *
 * ```ts import.meta.vitest name="Read a fractional Retry-After header"
 * import { RetryWaitFromSeconds } from "@/core/locator"
 * import * as Duration from "effect/Duration"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const wait = S.decodeUnknownOption(RetryWaitFromSeconds)("1.0005")
 * O.map(wait, Duration.toMillis) // => O.some(1001)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RetryWaitFromSeconds = S.BigDecimalFromString.pipe(
  S.decodeTo(
    RetryWait,
    T.transform({
      decode: flow(BigDecimal.multiply(thousand), BigDecimal.ceil(0), BigDecimal.toNumberUnsafe),
      encode: flow(BigDecimal.fromNumberUnsafe, BigDecimal.divideUnsafe(thousand)),
    })
  ),
  $I.annoteSchema("RetryWaitFromSeconds", {
    description: "The seconds of a Retry-After header, as a wait rounded up to whole milliseconds.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type RetryWait = typeof RetryWait.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RetryWait {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = number;
}

/**
 * **Details**
 *
 * `retryAfter` is the wait the site asked for, when it named one. A caller
 * that retries without it should back off on its own schedule.
 *
 * **Example** (Recover from a rate limit)
 *
 * ```ts import.meta.vitest name="Recover from a rate limit"
 * import { RateLimited } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(RateLimited.make({ platform: "redgifs" })).pipe(
 *   Effect.catchTag("RateLimited", () => Effect.succeed("retry later"))
 * )
 * Effect.runSync(outcome) // => "retry later"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class RateLimited extends S.TaggedError<
  RateLimited,
  {
    readonly brand: unique symbol;
  }
>($I`RateLimited`)(
  "RateLimited",
  {
    platform: Platform,
    retryAfter: absentKey(RetryWait, "How long the site asked the caller to wait."),
  },
  $I.annoteError<RateLimited>("RateLimited", {
    description: "The site is throttling requests; items already emitted remain valid.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RateLimited {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "RateLimited";
    readonly platform: Platform.Encoded;
    readonly retryAfter?: number;
  }
}

const Absence = LiteralKit(["missing", "private", "challenged"]).pipe(
  $I.annoteSchema("Absence", {
    description:
      "Why a site shows nothing: the target does not exist, its owner closed it, or the site asked for proof of a human.",
  })
);

declare namespace Absence {
  export type Encoded = typeof Absence.Encoded;
}

/**
 * **Example** (Tell a closed account from a missing one)
 *
 * ```ts import.meta.vitest name="Tell a closed account from a missing one"
 * import { Unavailable } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(Unavailable.make({ platform: "vsco", reason: "challenged" })).pipe(
 *   Effect.catchTag("Unavailable", ({ reason }) => Effect.succeed(reason))
 * )
 * Effect.runSync(outcome) // => "challenged"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class Unavailable extends S.TaggedError<
  Unavailable,
  {
    readonly brand: unique symbol;
  }
>($I`Unavailable`)(
  "Unavailable",
  { platform: Platform, reason: Absence },
  $I.annoteError<Unavailable>("Unavailable", {
    description: "The site answered and has nothing to show for the target.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Unavailable {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "Unavailable";
    readonly platform: Platform.Encoded;
    readonly reason: Absence.Encoded;
  }
}

/**
 * **Details**
 *
 * This is the failure of the machinery and not of the site: a browser that
 * would not start, an answer in a shape the mapper does not read, a helper
 * process that died. `detail` is for a log, never for branching.
 *
 * **Example** (Report a mapper that broke)
 *
 * ```ts import.meta.vitest name="Report a mapper that broke"
 * import { MapperFailed } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(MapperFailed.make({ platform: "onlyfans", detail: "browser closed" })).pipe(
 *   Effect.catchTag("MapperFailed", ({ detail }) => Effect.succeed(detail))
 * )
 * Effect.runSync(outcome) // => "browser closed"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class MapperFailed extends S.TaggedError<
  MapperFailed,
  {
    readonly brand: unique symbol;
  }
>($I`MapperFailed`)(
  "MapperFailed",
  { platform: Platform, detail: S.String },
  $I.annoteError<MapperFailed>("MapperFailed", {
    description: "The mapper itself broke before the site could answer or refuse.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace MapperFailed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "MapperFailed";
    readonly detail: string;
    readonly platform: Platform.Encoded;
  }
}

/**
 * **Example** (Explain why a traversal stopped)
 *
 * ```ts import.meta.vitest name="Explain why a traversal stopped"
 * import { MapFailure, RateLimited } from "@/core/locator"
 *
 * const reason = MapFailure.match(RateLimited.make({ platform: "redgifs" }), {
 *   AuthRequired: ({ platform }) => `sign in to ${platform}`,
 *   RateLimited: () => "retry later",
 *   Unavailable: ({ reason }) => reason,
 *   MapperFailed: ({ detail }) => detail,
 * })
 * reason // => "retry later"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const MapFailure = S.Union([AuthRequired, RateLimited, Unavailable, MapperFailed]).pipe(
  $I.annoteSchema("MapFailure", {
    description: "Why a traversal ended before the site ran out of items.",
  }),
  S.toTaggedUnion("_tag")
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type MapFailure = typeof MapFailure.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace MapFailure {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = AuthRequired.Encoded | RateLimited.Encoded | Unavailable.Encoded | MapperFailed.Encoded;
}
