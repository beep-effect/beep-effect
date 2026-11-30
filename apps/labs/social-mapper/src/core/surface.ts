/**
 * Surfaces: the listings of one account a crawl reads, and how far it got.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as SchemaUtils from "@beep/schema/SchemaUtils";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { Account, AccountUnresolved } from "./account.ts";
import { Standing } from "./inventory.ts";
import {
  Cursor,
  DzenCollection,
  FacebookCollection,
  FanslyCollection,
  InstagramCollection,
  InstagramHighlight,
  InstagramStories,
  Locator,
  OnlyFansCollection,
  PinterestCollection,
  Platform,
  PostLocatorFromUrl,
  RedditCollection,
  RedGifsCollection,
  SnapchatCollection,
  ThreadsCollection,
  TikTokCollection,
  Unavailable,
  VscoCollection,
  XCollection,
  YouTubeCollection,
} from "./locator.ts";
import type * as Identifier from "@beep/party-domain/Identifier";

const $I = $SocialMapperId.create("core/surface");

const InstagramListingKind = LiteralKit(["grid", "stories", "highlight"]).pipe(
  $I.annoteSchema("InstagramListingKind", {
    description: "Whether an Instagram surface is a grid tab, the current stories, or one highlight reel.",
  })
);

class InstagramGrid extends S.Opaque<InstagramGrid, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("grid"), tab: InstagramCollection.fields.tab }).pipe(
    $I.annoteSchema("InstagramGrid", { description: "One grid tab of an Instagram account." })
  )
) {}

declare namespace InstagramGrid {
  export interface Encoded {
    readonly kind: "grid";
    readonly tab: "posts" | "reels" | "tagged";
  }
}

class InstagramStoriesListing extends S.Opaque<InstagramStoriesListing, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("stories") }).pipe(
    $I.annoteSchema("InstagramStoriesListing", { description: "The current stories of an Instagram account." })
  )
) {}

declare namespace InstagramStoriesListing {
  export interface Encoded {
    readonly kind: "stories";
  }
}

class InstagramHighlightListing extends S.Opaque<InstagramHighlightListing, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("highlight"), id: InstagramHighlight.fields.id }).pipe(
    $I.annoteSchema("InstagramHighlightListing", { description: "One highlight reel of an Instagram account." })
  )
) {}

declare namespace InstagramHighlightListing {
  export interface Encoded {
    readonly id: string;
    readonly kind: "highlight";
  }
}

/**
 * **Example** (Name one Instagram highlight reel)
 *
 * ```ts import.meta.vitest name="Name one Instagram highlight reel"
 * import { InstagramListing } from "@/core/surface"
 *
 * const reel = InstagramListing.cases.highlight.make({ id: "17912345678901234" })
 * InstagramListing.guards.grid(reel) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const InstagramListing = InstagramListingKind.mapMembers(() =>
  Tuple.make(InstagramGrid, InstagramStoriesListing, InstagramHighlightListing)
).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("InstagramListing", {
    description: "Which listing of an Instagram account, discriminated by `kind`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type InstagramListing = typeof InstagramListing.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace InstagramListing {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = InstagramGrid.Encoded | InstagramStoriesListing.Encoded | InstagramHighlightListing.Encoded;
}

class XListing extends S.Opaque<XListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("x"), tab: XCollection.fields.tab }).pipe(
    $I.annoteSchema("XListing", { description: "One timeline tab of an X account." })
  )
) {}

declare namespace XListing {
  export interface Encoded {
    readonly platform: "x";
    readonly tab: "tweets" | "media" | "replies" | "highlights";
  }
}

class YouTubeListing extends S.Opaque<YouTubeListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("youtube"), tab: YouTubeCollection.fields.tab }).pipe(
    $I.annoteSchema("YouTubeListing", { description: "One tab of a YouTube channel." })
  )
) {}

declare namespace YouTubeListing {
  export interface Encoded {
    readonly platform: "youtube";
    readonly tab: "home" | "videos" | "shorts" | "streams";
  }
}

class RedGifsListing extends S.Opaque<RedGifsListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("redgifs") }).pipe(
    $I.annoteSchema("RedGifsListing", { description: "Every clip of a RedGifs account." })
  )
) {}

declare namespace RedGifsListing {
  export interface Encoded {
    readonly platform: "redgifs";
  }
}

class FacebookListing extends S.Opaque<FacebookListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("facebook"), tab: FacebookCollection.fields.tab }).pipe(
    $I.annoteSchema("FacebookListing", { description: "One listing of a Facebook page." })
  )
) {}

declare namespace FacebookListing {
  export interface Encoded {
    readonly platform: "facebook";
    readonly tab: "posts" | "photos" | "albums" | "reels";
  }
}

class FanslyListing extends S.Opaque<FanslyListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("fansly") }).pipe(
    $I.annoteSchema("FanslyListing", { description: "Every post of a Fansly account." })
  )
) {}

declare namespace FanslyListing {
  export interface Encoded {
    readonly platform: "fansly";
  }
}

class InstagramSurfaceListing extends S.Opaque<InstagramSurfaceListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("instagram"), listing: InstagramListing }).pipe(
    $I.annoteSchema("InstagramSurfaceListing", { description: "One listing of an Instagram account." })
  )
) {}

declare namespace InstagramSurfaceListing {
  export interface Encoded {
    readonly listing: InstagramListing.Encoded;
    readonly platform: "instagram";
  }
}

class OnlyFansListing extends S.Opaque<OnlyFansListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("onlyfans") }).pipe(
    $I.annoteSchema("OnlyFansListing", { description: "Every post of an OnlyFans account." })
  )
) {}

declare namespace OnlyFansListing {
  export interface Encoded {
    readonly platform: "onlyfans";
  }
}

class PinterestListing extends S.Opaque<PinterestListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("pinterest") }).pipe(
    $I.annoteSchema("PinterestListing", { description: "Every pin a Pinterest account saved." })
  )
) {}

declare namespace PinterestListing {
  export interface Encoded {
    readonly platform: "pinterest";
  }
}

class SnapchatListing extends S.Opaque<SnapchatListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("snapchat"), tab: SnapchatCollection.fields.tab }).pipe(
    $I.annoteSchema("SnapchatListing", { description: "One listing of a public Snapchat profile." })
  )
) {}

declare namespace SnapchatListing {
  export interface Encoded {
    readonly platform: "snapchat";
    readonly tab: "profile" | "stories" | "spotlight";
  }
}

class ThreadsListing extends S.Opaque<ThreadsListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("threads"), tab: ThreadsCollection.fields.tab }).pipe(
    $I.annoteSchema("ThreadsListing", { description: "One tab of a Threads profile." })
  )
) {}

declare namespace ThreadsListing {
  export interface Encoded {
    readonly platform: "threads";
    readonly tab: "posts" | "media" | "replies" | "reposts";
  }
}

class TikTokListing extends S.Opaque<TikTokListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("tiktok") }).pipe(
    $I.annoteSchema("TikTokListing", { description: "Every post of a TikTok account." })
  )
) {}

declare namespace TikTokListing {
  export interface Encoded {
    readonly platform: "tiktok";
  }
}

class VscoListing extends S.Opaque<VscoListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("vsco") }).pipe(
    $I.annoteSchema("VscoListing", { description: "The gallery of a VSCO account." })
  )
) {}

declare namespace VscoListing {
  export interface Encoded {
    readonly platform: "vsco";
  }
}

class RedditListing extends S.Opaque<RedditListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("reddit"), tab: RedditCollection.fields.tab }).pipe(
    $I.annoteSchema("RedditListing", { description: "One listing of a Reddit user's activity." })
  )
) {}

declare namespace RedditListing {
  export interface Encoded {
    readonly platform: "reddit";
    readonly tab: "overview" | "submitted";
  }
}

class DzenListing extends S.Opaque<DzenListing, { readonly brand: unique symbol }>()(
  S.Struct({ platform: S.tag("dzen") }).pipe(
    $I.annoteSchema("DzenListing", { description: "Every publication of a Dzen channel." })
  )
) {}

declare namespace DzenListing {
  export interface Encoded {
    readonly platform: "dzen";
  }
}

/**
 * **Details**
 *
 * The listings a site offers are the collection targets its locator reads,
 * less the part that names the account: the tab vocabulary of each site is the
 * one its locator already decodes. A site with a single listing has a member
 * that carries nothing but its platform.
 *
 * **Example** (Name the tagged tab of an Instagram account)
 *
 * ```ts import.meta.vitest name="Name the tagged tab of an Instagram account"
 * import { SurfaceListing } from "@/core/surface"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const tagged = S.decodeUnknownOption(SurfaceListing)({
 *   platform: "instagram",
 *   listing: { kind: "grid", tab: "tagged" },
 * })
 * O.map(tagged, SurfaceListing.tagged) // => O.some(true)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SurfaceListing = Platform.mapMembers(() =>
  Tuple.make(
    XListing,
    YouTubeListing,
    RedGifsListing,
    FacebookListing,
    FanslyListing,
    InstagramSurfaceListing,
    OnlyFansListing,
    PinterestListing,
    SnapchatListing,
    ThreadsListing,
    TikTokListing,
    VscoListing,
    RedditListing,
    DzenListing
  )
).pipe(
  S.toTaggedUnion("platform"),
  $I.annoteSchema("SurfaceListing", { description: "Which listing of an account a surface is, per site." }),
  SchemaUtils.withStatics((schema) => ({
    tagged: schema.matchOrElse(
      {
        instagram: ({ listing }) => InstagramListing.guards.grid(listing) && listing.tab === "tagged",
      },
      () => false
    ),
  }))
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type SurfaceListing = typeof SurfaceListing.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SurfaceListing {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded =
    | XListing.Encoded
    | YouTubeListing.Encoded
    | RedGifsListing.Encoded
    | FacebookListing.Encoded
    | FanslyListing.Encoded
    | InstagramSurfaceListing.Encoded
    | OnlyFansListing.Encoded
    | PinterestListing.Encoded
    | SnapchatListing.Encoded
    | ThreadsListing.Encoded
    | TikTokListing.Encoded
    | VscoListing.Encoded
    | RedditListing.Encoded
    | DzenListing.Encoded;
}

/**
 * **Example** (Key the posts grid of an account)
 *
 * ```ts import.meta.vitest name="Key the posts grid of an account"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const key = S.decodeUnknownOption(SurfaceKey)({
 *   account: "party-acct:1",
 *   listing: { platform: "instagram", listing: { kind: "grid", tab: "posts" } },
 * })
 * O.map(key, ({ account }) => account) // => O.some(Ids.AccountId.make("party-acct:1"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SurfaceKey extends S.Opaque<SurfaceKey, { readonly brand: unique symbol }>()(
  S.Struct({
    account: Ids.AccountId.pipe(S.annotateKey({ description: "Account whose listing this is." })),
    listing: SurfaceListing,
  }).pipe($I.annoteSchema("SurfaceKey", { description: "One listing of one account." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SurfaceKey {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: string;
    readonly listing: SurfaceListing.Encoded;
  }
}

/**
 * **Details**
 *
 * A post the site no longer shows or keeps private, or one naming an account
 * the lab cannot key, fails the same way on every read, so a run passes over
 * it and keeps going instead of ending there. A throttled or challenged site,
 * a lost browser or a failed write still end the run.
 *
 * **Example** (Note a post a run passed over)
 *
 * ```ts import.meta.vitest name="Note a post a run passed over"
 * import { Locator, PostLocator, RedGifsTarget, Unavailable } from "@/core/locator"
 * import { SkippedPost } from "@/core/surface"
 *
 * const skipped = SkippedPost.make({
 *   source: PostLocator.make(Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "gone" }) })),
 *   failure: Unavailable.make({ platform: "redgifs", reason: "missing" }),
 * })
 * skipped.failure._tag // => "Unavailable"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkippedPost extends S.Opaque<SkippedPost, { readonly brand: unique symbol }>()(
  S.Struct({
    source: PostLocatorFromUrl.pipe(S.annotateKey({ description: "The post the run could not keep." })),
    failure: S.Union([Unavailable, AccountUnresolved]).pipe(
      S.annotateKey({ description: "Why reading or recording the post failed." })
    ),
  }).pipe(
    $I.annoteSchema("SkippedPost", {
      description: "A post a run passed over because reading or recording it fails the same way every time.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SkippedPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly failure: Unavailable.Encoded | AccountUnresolved.Encoded;
    readonly source: PostLocatorFromUrl.Encoded;
  }
}

const unmapped = Effect.sync(() => Standing.cases.unmapped.make({}));

const instagramTarget = (listing: InstagramListing, handle: O.Option<Identifier.NormalizedHandle>) =>
  pipe(
    InstagramListing.match(listing, {
      grid: ({ tab }) => O.flatMap(handle, (user) => InstagramCollection.makeOption({ user, tab })),
      stories: () => O.flatMap(handle, (user) => InstagramStories.makeOption({ user })),
      highlight: ({ id }) => InstagramHighlight.makeOption({ id }),
    }),
    O.flatMap((target) => Locator.cases.instagram.makeOption({ target }))
  );

const nativeOr = (account: Account, byId: (native: string) => string, byHandle: (handle: string) => string) =>
  O.orElse(O.map(Account.native(account), byId), () => O.map(Account.handle(account), byHandle));

const youtubeChannel = S.decodeUnknownOption(YouTubeCollection.fields.channel);
const facebookPage = S.decodeUnknownOption(FacebookCollection.fields.page);
const dzenChannel = S.decodeUnknownOption(DzenCollection.fields.channel);

const locatorOf = (listing: SurfaceListing, account: Account): O.Option<Locator> => {
  const handle = Account.handle(account);
  return SurfaceListing.match(listing, {
    x: ({ tab }) =>
      pipe(
        O.flatMap(handle, (value) => XCollection.makeOption({ handle: value, tab })),
        O.flatMap((target) => Locator.cases.x.makeOption({ target }))
      ),
    youtube: ({ tab }) =>
      pipe(
        nativeOr(
          account,
          (id) => `/channel/${id}`,
          (value) => `/@${value}`
        ),
        O.flatMap(youtubeChannel),
        O.flatMap((channel) => YouTubeCollection.makeOption({ channel, tab })),
        O.flatMap((target) => Locator.cases.youtube.makeOption({ target }))
      ),
    redgifs: () =>
      pipe(
        O.flatMap(handle, (user) => RedGifsCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.redgifs.makeOption({ target }))
      ),
    facebook: ({ tab }) =>
      pipe(
        tab === "posts"
          ? nativeOr(
              account,
              (id) => `/profile.php?id=${id}`,
              (value) => `/${value}`
            )
          : O.map(handle, (value) => `/${value}`),
        O.flatMap(facebookPage),
        O.flatMap((page) => FacebookCollection.makeOption({ page, tab })),
        O.flatMap((target) => Locator.cases.facebook.makeOption({ target }))
      ),
    fansly: () =>
      pipe(
        O.flatMap(handle, (user) => FanslyCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.fansly.makeOption({ target }))
      ),
    instagram: ({ listing: inner }) => instagramTarget(inner, handle),
    onlyfans: () =>
      pipe(
        O.flatMap(handle, (user) => OnlyFansCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.onlyfans.makeOption({ target }))
      ),
    pinterest: () =>
      pipe(
        O.flatMap(handle, (user) => PinterestCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.pinterest.makeOption({ target }))
      ),
    snapchat: ({ tab }) =>
      pipe(
        O.flatMap(handle, (user) => SnapchatCollection.makeOption({ user, tab })),
        O.flatMap((target) => Locator.cases.snapchat.makeOption({ target }))
      ),
    threads: ({ tab }) =>
      pipe(
        O.flatMap(handle, (user) => ThreadsCollection.makeOption({ user, tab })),
        O.flatMap((target) => Locator.cases.threads.makeOption({ target }))
      ),
    tiktok: () =>
      pipe(
        O.flatMap(handle, (user) => TikTokCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.tiktok.makeOption({ target }))
      ),
    vsco: () =>
      pipe(
        O.flatMap(handle, (user) => VscoCollection.makeOption({ user })),
        O.flatMap((target) => Locator.cases.vsco.makeOption({ target }))
      ),
    reddit: ({ tab }) =>
      pipe(
        O.flatMap(handle, (user) => RedditCollection.makeOption({ user, tab })),
        O.flatMap((target) => Locator.cases.reddit.makeOption({ target }))
      ),
    dzen: () =>
      pipe(
        nativeOr(
          account,
          (id) => `/id/${id}`,
          (value) => `/${value}`
        ),
        O.flatMap(dzenChannel),
        O.flatMap((channel) => DzenCollection.makeOption({ channel })),
        O.flatMap((target) => Locator.cases.dzen.makeOption({ target }))
      ),
  });
};

const sameAccount = S.toEquivalence(Ids.AccountId);

const samePlatform = S.toEquivalence(Platform);

/**
 * **Details**
 *
 * This is the crawl state the old `Inventory` kept per URL, keyed instead by
 * account and listing, so a rename keeps it. The posts a crawl finds are
 * stored apart and name the surfaces they were found on.
 *
 * **Example** (Derive the address of a tagged tab from the current handle)
 *
 * ```ts import.meta.vitest name="Derive the address of a tagged tab from the current handle"
 * import { Account, AccountIdentity } from "@/core/account"
 * import { LocatorFromUrl } from "@/core/locator"
 * import { InstagramListing, Surface, SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const account = Account.make({
 *   id: Ids.AccountId.make("party-acct:1"),
 *   platform: "instagram",
 *   identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("example") }),
 * })
 * const listing = SurfaceListing.cases.instagram.make({
 *   listing: InstagramListing.cases.grid.make({ tab: "tagged" }),
 * })
 * const surface = Surface.empty(SurfaceKey.make({ account: account.id, listing }))
 * const href = O.flatMap(Surface.address(surface, account), S.encodeOption(LocatorFromUrl))
 * href // => O.some("https://www.instagram.com/example/tagged")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Surface extends S.Opaque<Surface, { readonly brand: unique symbol }>()(
  S.Struct({
    key: SurfaceKey,
    standing: Standing.pipe(
      S.annotateKey({ description: "Where the crawl of the surface stands and how its last run ended." }),
      S.withDecodingDefaultTypeKey(unmapped),
      S.withConstructorDefault(unmapped)
    ),
    cursor: Cursor.pipe(
      S.annotateKey({ description: "Where the next run resumes, when the site handed out a token." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    pages: S.Natural.pipe(
      S.annotateKey({ description: "Pages the runs of this surface have stored." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(0)),
      S.withConstructorDefault(Effect.succeed(0))
    ),
    skipped: S.Array(SkippedPost).pipe(
      S.annotateKey({ description: "Posts the runs since the last fresh start passed over, in the order met." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("Surface", { description: "One listing of one account and the state of its crawl." }))
) {
  static readonly empty = (key: SurfaceKey): Surface => Surface.make({ key });

  static readonly rekey = (surface: Surface, key: SurfaceKey): Surface =>
    Surface.make({
      key,
      standing: surface.standing,
      cursor: surface.cursor,
      pages: surface.pages,
      skipped: surface.skipped,
    });

  static readonly address = ({ key }: Surface, account: Account): O.Option<Locator> =>
    pipe(
      O.liftPredicate(
        account,
        ({ id, platform }) => sameAccount(id, key.account) && samePlatform(platform, key.listing.platform)
      ),
      O.flatMap((owner) => locatorOf(key.listing, owner))
    );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Surface {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly cursor?: string;
    readonly key: SurfaceKey.Encoded;
    readonly pages?: number;
    readonly skipped?: ReadonlyArray<SkippedPost.Encoded>;
    readonly standing?: Standing.Encoded;
  }
}
