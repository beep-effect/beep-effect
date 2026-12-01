/**
 * The shapes the window shows, derived from what the server answers: a
 * standing in words, a failure in plain words, the listings an account
 * offers, and a post's slots as tiles.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Sha256 from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Equal from "effect/Equal";
import { dual, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { RpcClientError } from "effect/rpc/RpcClientError";
import * as S from "effect/Schema";
import { Account, AccountNotFound, AccountUnresolved } from "@/core/account";
import { AssetNotFound, UnsupportedMedia } from "@/core/asset";
import { BrowserFailed } from "@/core/browser";
import { MediaKind } from "@/core/content";
import { AccountClaimed, AccountLink, LinkBasis, LinkNotFound, LinkSettled, SuggestionStanding } from "@/core/link";
import { Platform, PostLocatorFromUrl } from "@/core/locator";
import { CanonicalRemoval, NotAReference, PartyNotFound, PartyProfile, ReferenceNotHeld } from "@/core/party";
import { Ordinal, PostId } from "@/core/post";
import { Standing } from "@/core/standing";
import { StorageFailed } from "@/core/storage";
import { InstagramListing, Surface, SurfaceKey, SurfaceListing } from "@/core/surface";
import { SurfaceBusy, SurfaceUnaddressable } from "@/core/surface.runs";
import { LibraryUnreachable } from "./Client.ts";
import { EntryUnreadable, LabelMissing, PartyKind, PictureMissing } from "./Forms.ts";
import { PictureUnreadable } from "./Upload.ts";
import type * as Party from "@beep/party-domain/Party";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { LinkedAccount } from "@/core/link";
import type { MapFailure, PostLocator } from "@/core/locator";
import type { StoredPost } from "@/core/post";
import type { SlotFailure, SlotReport } from "@/core/surface.download";

const $I = $SocialMapperId.create("client/View");

/**
 * **Example** (Name the loudest tone)
 *
 * ```ts import.meta.vitest name="Name the loudest tone"
 * import { Tone } from "@/client/View"
 *
 * Tone.is.destructive("destructive") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Tone = LiteralKit(["default", "secondary", "destructive", "outline"]).pipe(
  $I.annoteSchema("Tone", { description: "How loudly a status is shown." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Tone = typeof Tone.Type;

/**
 * **Example** (Word a finished crawl)
 *
 * ```ts import.meta.vitest name="Word a finished crawl"
 * import { Status } from "@/client/View"
 *
 * Status.make({ label: "Complete", tone: "secondary" }).label // => "Complete"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Status extends S.Opaque<Status, { readonly brand: unique symbol }>()(
  S.Struct({ label: S.String, tone: Tone }).pipe(
    $I.annoteSchema("Status", { description: "A surface's standing in words a user reads." })
  )
) {}

/**
 * Says why a run failed in words a user can act on.
 *
 * **Example** (Explain a refused sign-in)
 *
 * ```ts import.meta.vitest name="Explain a refused sign-in"
 * import { reason } from "@/client/View"
 * import { AuthRequired } from "@/core/locator"
 *
 * reason(AuthRequired.make({ platform: "onlyfans" })) // => "Sign in to onlyfans, then map again"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const reason = Match.type<MapFailure>().pipe(
  Match.tagsExhaustive({
    AuthRequired: ({ platform }) => `Sign in to ${platform}, then map again`,
    RateLimited: ({ platform }) => `${platform} asked for a pause`,
    Unavailable: ({ reason: why }) => `The listing is ${why}`,
    MapperFailed: ({ detail }) => detail,
  })
);

const problem = Match.type<SlotFailure["problem"]>().pipe(
  Match.tags({
    FetchFailed: ({ detail }) => `the file could not be fetched (${detail})`,
    SlotNotFound: () => "the post no longer holds it",
    Unavailable: ({ reason: why }) => `the post is ${why}`,
    UnsupportedMedia: ({ detail }) => `the lab cannot keep that kind of file (${detail})`,
  }),
  Match.orElse(reason)
);

/**
 * Says which slot of a download was not saved, and why.
 *
 * **Example** (Explain a slot that would not fetch)
 *
 * ```ts import.meta.vitest name="Explain a slot that would not fetch"
 * import { slotTrouble } from "@/client/View"
 * import { PostId } from "@/core/post"
 * import { FetchFailed, SlotFailure } from "@/core/surface.download"
 *
 * const failure = SlotFailure.make({ post: PostId.make("post:1"), ordinal: 0, problem: FetchFailed.make({ detail: "404" }) })
 * slotTrouble(failure) // => "post:1, file 1: the file could not be fetched (404)"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const slotTrouble = ({ ordinal, post, problem: why }: SlotFailure): string =>
  `${post}, file ${ordinal + 1}: ${problem(why)}`;

/**
 * Sums up what a download came to: the files it saved, those already held
 * and those it could not save.
 *
 * **Example** (Sum up a download with one failure)
 *
 * ```ts import.meta.vitest name="Sum up a download with one failure"
 * import { downloaded } from "@/client/View"
 * import { PostId } from "@/core/post"
 * import { FetchFailed, SlotFailure, SlotReport } from "@/core/surface.download"
 *
 * const failure = SlotFailure.make({ post: PostId.make("post:1"), ordinal: 0, problem: FetchFailed.make({ detail: "404" }) })
 * const report = SlotReport.make({ saved: 2, held: 1, failures: [failure] })
 * downloaded(report) // => "Saved 2 new files, 1 already held, 1 not saved."
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const downloaded = ({ failures, held, saved }: SlotReport): string =>
  `Saved ${saved} new ${saved === 1 ? "file" : "files"}, ${held} already held, ${A.length(failures)} not saved.`;

/**
 * Words a surface's standing for the window.
 *
 * **Example** (Word a surface that was never mapped)
 *
 * ```ts import.meta.vitest name="Word a surface that was never mapped"
 * import { status } from "@/client/View"
 * import { Standing } from "@/core/standing"
 *
 * status(Standing.cases.unmapped.make({})).label // => "Not mapped"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const status = Standing.match({
  unmapped: () => Status.make({ label: "Not mapped", tone: "outline" }),
  mapping: ({ placed }) => Status.make({ label: `Mapping, ${placed} new`, tone: "default" }),
  complete: () => Status.make({ label: "Complete", tone: "secondary" }),
  partial: ({ halt }) => Status.make({ label: `Partial (${halt})`, tone: "outline" }),
  failed: ({ failure }) => Status.make({ label: reason(failure), tone: "destructive" }),
});

const Explained = S.Union([
  AccountClaimed,
  AccountNotFound,
  AccountUnresolved,
  AssetNotFound,
  BrowserFailed,
  CanonicalRemoval,
  EntryUnreadable,
  LabelMissing,
  LibraryUnreachable,
  LinkNotFound,
  LinkSettled,
  NotAReference,
  PartyNotFound,
  PictureMissing,
  PictureUnreadable,
  ReferenceNotHeld,
  RpcClientError,
  StorageFailed,
  SurfaceBusy,
  SurfaceUnaddressable,
  UnsupportedMedia,
]).pipe($I.annoteSchema("Explained", { description: "A failure the window has its own words for." }));

type Explained = typeof Explained.Type;

const isExplained = S.is(Explained);

const words = Match.type<Explained>().pipe(
  Match.tagsExhaustive({
    AccountClaimed: () => "That account already belongs to another party. Remove it there first.",
    AccountNotFound: () => "That account is no longer kept.",
    AccountUnresolved: ({ detail, platform }) => `No ${platform} account could be found from that: ${detail}`,
    AssetNotFound: () => "That picture is no longer held by the lab.",
    BrowserFailed: ({ detail }) => detail,
    CanonicalRemoval: () => "The canonical image cannot be removed. Make another image canonical first.",
    EntryUnreadable: ({ text }) => `"${text}" is not the address of a profile or a handle the lab knows.`,
    LabelMissing: () => "Type a name for the party.",
    LibraryUnreachable: () => "The library server did not answer.",
    LinkNotFound: () => "That account is no longer linked to this party.",
    LinkSettled: () => "That suggestion was already answered.",
    NotAReference: () => "That picture is not one of this party's reference images.",
    PartyNotFound: () => "That party is no longer kept.",
    PictureMissing: () => "Choose a picture of the party.",
    PictureUnreadable: ({ file }) => `The file ${file} could not be read.`,
    ReferenceNotHeld: () => "That picture is not held by the lab.",
    RpcClientError: () => "The library server did not answer.",
    StorageFailed: ({ detail }) => `The library could not be written: ${detail}`,
    SurfaceBusy: () => "A run is already reading this listing.",
    SurfaceUnaddressable: () => "The account has no handle or id to build this listing's address from.",
    UnsupportedMedia: ({ detail }) => `That file is not a picture the lab can keep (${detail}).`,
  })
);

const pretty = <E>(cause: Cause.Cause<E>): string =>
  pipe(
    Cause.prettyErrors(cause),
    A.head,
    O.map(({ message }) => message),
    O.getOrElse(() => "Something went wrong.")
  );

/**
 * Says what went wrong in a failed call, in plain words where the window
 * knows the failure.
 *
 * **Details**
 *
 * A result that is not a failure, or whose cause is only an interruption,
 * says nothing. A failure the window has no words for falls back to the
 * error's own message.
 *
 * **Example** (Explain a refused removal)
 *
 * ```ts import.meta.vitest name="Explain a refused removal"
 * import { trouble } from "@/client/View"
 * import { CanonicalRemoval } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AsyncResult from "effect/reactivity/AsyncResult"
 * import * as O from "effect/Option"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const failed = AsyncResult.fail(CanonicalRemoval.make({ party: PartyId.make(1), asset }))
 * O.isSome(trouble(failed)) // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const trouble = <A, E>(result: AsyncResult.AsyncResult<A, E>): O.Option<string> =>
  pipe(
    O.liftPredicate(result, AsyncResult.isFailure),
    O.filter(({ cause }) => !Cause.hasInterruptsOnly(cause)),
    O.map(({ cause }) =>
      pipe(
        Cause.findErrorOption(cause),
        O.filter(isExplained),
        O.map(words),
        O.getOrElse(() => pretty(cause))
      )
    )
  );

/**
 * Names the kind of a party the way the window shows it.
 *
 * **Example** (Name a collective)
 *
 * ```ts import.meta.vitest name="Name a collective"
 * import { kindName } from "@/client/View"
 *
 * kindName("CollectiveAgent") // => "Collective"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const kindName = PartyKind.match({
  Person: () => "Person",
  Organization: () => "Organisation",
  CollectiveAgent: () => "Collective",
});

/**
 * Names the kind of a kept party.
 *
 * **Example** (Name a person)
 *
 * ```ts import.meta.vitest name="Name a person"
 * import { partyKind } from "@/client/View"
 * import * as Party from "@beep/party-domain/Party"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * partyKind(Party.Person.make({ id: PartyId.make(1), keys: [], label: "Dana" })) // => "Person"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const partyKind = ({ _tag }: Party.Party): string => kindName(_tag);

/**
 * The address the server keeps an asset's bytes at.
 *
 * **Example** (Address a held picture)
 *
 * ```ts import.meta.vitest name="Address a held picture"
 * import { assetPath } from "@/client/View"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * assetPath(asset).startsWith("/assets/") // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const assetPath = (asset: Sha256.Sha256Hex): string => `/assets/${asset}`;

/**
 * Names an account by its handle, or by the id its site gave it when no
 * handle is known.
 *
 * **Example** (Name an account by its handle)
 *
 * ```ts import.meta.vitest name="Name an account by its handle"
 * import { accountName } from "@/client/View"
 * import { Account, AccountIdentity } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * accountName(
 *   Account.make({
 *     id: Ids.AccountId.make("party-acct:instagram:1"),
 *     platform: "instagram",
 *     identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("dana") }),
 *   })
 * ) // => "@dana"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const accountName = (account: Account): string =>
  pipe(
    Account.handle(account),
    O.map((handle) => `@${handle}`),
    O.orElse(() => O.map(Account.native(account), (native) => `#${native}`)),
    O.getOrElse(() => account.id)
  );

const instagramName = InstagramListing.match({
  grid: ({ tab }) => tab,
  stories: () => "stories",
  highlight: ({ id }) => `highlight ${id}`,
});

/**
 * Names one listing of an account the way its site does.
 *
 * **Example** (Name the tagged tab)
 *
 * ```ts import.meta.vitest name="Name the tagged tab"
 * import { listingName } from "@/client/View"
 * import { InstagramListing, SurfaceListing } from "@/core/surface"
 *
 * listingName(
 *   SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab: "tagged" }) })
 * ) // => "tagged"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const listingName: (listing: SurfaceListing) => string = SurfaceListing.match({
  x: ({ tab }) => tab,
  youtube: ({ tab }) => tab,
  redgifs: () => "clips",
  facebook: ({ tab }) => tab,
  fansly: () => "posts",
  instagram: ({ listing }) => instagramName(listing),
  onlyfans: () => "posts",
  pinterest: () => "pins",
  snapchat: ({ tab }) => tab,
  threads: ({ tab }) => tab,
  tiktok: () => "posts",
  vsco: () => "gallery",
  reddit: ({ tab }) => tab,
  dzen: () => "publications",
});

const grid = (tab: "posts" | "reels" | "tagged") =>
  SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab }) });

/**
 * The listings the window offers to map for an account of a platform.
 *
 * **Example** (Offer the grid tabs and stories of an Instagram account)
 *
 * ```ts import.meta.vitest name="Offer the grid tabs and stories of an Instagram account"
 * import { listingName, offeredListings } from "@/client/View"
 * import * as A from "effect/Array"
 *
 * A.map(offeredListings("instagram"), listingName) // => ["posts", "reels", "tagged", "stories"]
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const offeredListings: (platform: Platform) => ReadonlyArray<SurfaceListing> = Platform.match({
  x: () => [SurfaceListing.cases.x.make({ tab: "tweets" }), SurfaceListing.cases.x.make({ tab: "media" })],
  youtube: () => [
    SurfaceListing.cases.youtube.make({ tab: "videos" }),
    SurfaceListing.cases.youtube.make({ tab: "shorts" }),
  ],
  redgifs: () => [SurfaceListing.cases.redgifs.make({})],
  facebook: () => [
    SurfaceListing.cases.facebook.make({ tab: "posts" }),
    SurfaceListing.cases.facebook.make({ tab: "photos" }),
  ],
  fansly: () => [SurfaceListing.cases.fansly.make({})],
  instagram: () => [
    grid("posts"),
    grid("reels"),
    grid("tagged"),
    SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.stories.make({}) }),
  ],
  onlyfans: () => [SurfaceListing.cases.onlyfans.make({})],
  pinterest: () => [SurfaceListing.cases.pinterest.make({})],
  snapchat: () => [
    SurfaceListing.cases.snapchat.make({ tab: "profile" }),
    SurfaceListing.cases.snapchat.make({ tab: "spotlight" }),
  ],
  threads: () => [SurfaceListing.cases.threads.make({ tab: "posts" })],
  tiktok: () => [SurfaceListing.cases.tiktok.make({})],
  vsco: () => [SurfaceListing.cases.vsco.make({})],
  reddit: () => [SurfaceListing.cases.reddit.make({ tab: "submitted" })],
  dzen: () => [SurfaceListing.cases.dzen.make({})],
});

const sameListing = S.toEquivalence(SurfaceListing);

/**
 * The surfaces to show for an account: every listing offered for its
 * platform, kept or not yet, then any other listing the lab keeps for it.
 *
 * **Details**
 *
 * An offered listing the lab keeps shows as kept; one it does not shows as
 * never mapped, and mapping it creates it.
 *
 * **Example** (Show the offered listings of an account nothing was mapped for)
 *
 * ```ts import.meta.vitest name="Show the offered listings of an account nothing was mapped for"
 * import { surfacesOf } from "@/client/View"
 * import { Account, AccountIdentity } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * const account = Account.make({
 *   id: Ids.AccountId.make("party-acct:tiktok:1"),
 *   platform: "tiktok",
 *   identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("dana") }),
 * })
 * surfacesOf(account, []).length // => 1
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const surfacesOf: {
  (kept: ReadonlyArray<Surface>): (account: Account) => ReadonlyArray<Surface>;
  (account: Account, kept: ReadonlyArray<Surface>): ReadonlyArray<Surface>;
} = dual(2, (account: Account, kept: ReadonlyArray<Surface>): ReadonlyArray<Surface> => {
  const listings = offeredListings(account.platform);
  const shown = A.map(listings, (listing) =>
    pipe(
      A.findFirst(kept, ({ key }) => sameListing(key.listing, listing)),
      O.getOrElse(() => Surface.empty(SurfaceKey.make({ account: account.id, listing })))
    )
  );
  const others = A.filter(kept, ({ key }) => !A.some(listings, (listing) => sameListing(listing, key.listing)));
  return A.appendAll(shown, others);
});

/**
 * Whether a link is kept for the party, declared or a suggestion it said yes
 * to, as opposed to a suggestion waiting for an answer or turned down.
 *
 * **Example** (Count a declared link as kept)
 *
 * ```ts import.meta.vitest name="Count a declared link as kept"
 * import { confirmedAccounts } from "@/client/View"
 *
 * confirmedAccounts([]) // => []
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const confirmedAccounts = (links: ReadonlyArray<LinkedAccount>): ReadonlyArray<Account> =>
  A.map(
    A.filter(links, ({ link }) => AccountLink.confirmed(link)),
    ({ account }) => account
  );

/**
 * The links the window lists for a party: kept ones and suggestions still
 * waiting for an answer, without the suggestions it turned down.
 *
 * **Example** (List no links for a party with none)
 *
 * ```ts import.meta.vitest name="List no links for a party with none"
 * import { shownLinks } from "@/client/View"
 *
 * shownLinks([]) // => []
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const shownLinks = (links: ReadonlyArray<LinkedAccount>): ReadonlyArray<LinkedAccount> =>
  A.filter(links, ({ link }) => AccountLink.confirmed(link) || AccountLink.proposed(link));

/**
 * **Example** (Show a slot that is not saved yet)
 *
 * ```ts import.meta.vitest name="Show a slot that is not saved yet"
 * import { Tile } from "@/client/View"
 * import { PostId } from "@/core/post"
 * import * as O from "effect/Option"
 *
 * const tile = Tile.make({
 *   post: PostId.make("post:1"),
 *   ordinal: 0,
 *   kind: "image",
 *   asset: O.none(),
 *   address: "https://www.instagram.com/p/abc",
 *   publishedAt: O.none(),
 *   taggedHere: false,
 * })
 * O.isNone(tile.asset) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Tile extends S.Opaque<Tile, { readonly brand: unique symbol }>()(
  S.Struct({
    post: PostId,
    ordinal: Ordinal,
    kind: MediaKind,
    asset: S.Option(Sha256.Sha256Hex).pipe(S.annotateKey({ description: "The saved file, once it is saved." })),
    address: S.String.pipe(S.annotateKey({ description: "Where the post is opened on its site." })),
    publishedAt: S.Option(S.DateTimeUtc).pipe(S.annotateKey({ description: "When the post was published." })),
    taggedHere: S.Boolean.pipe(
      S.annotateKey({ description: "Whether the slot's tags name one of the party's accounts; a hint only." })
    ),
  }).pipe($I.annoteSchema("Tile", { description: "One media slot of a post as the posts grid shows it." }))
) {}

const sameAccount = S.toEquivalence(Ids.AccountId);

const addressOf = S.encodeOption(PostLocatorFromUrl);

/**
 * The address a post opens at on its site, or nothing when it has none.
 *
 * **Example** (Open an Instagram post)
 *
 * ```ts import.meta.vitest name="Open an Instagram post"
 * import { postAddress } from "@/client/View"
 * import { PostLocatorFromUrl } from "@/core/locator"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const locator = S.decodeOption(PostLocatorFromUrl)("https://www.instagram.com/p/CxYz_12-aa")
 * O.map(locator, postAddress) // => O.some("https://www.instagram.com/p/CxYz_12-aa")
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const postAddress = (source: PostLocator): string => O.getOrElse(addressOf(source), () => "");

/**
 * The tiles of a surface's posts, in the order the surface lists them and
 * each post's gallery order.
 *
 * **Details**
 *
 * A slot is `taggedHere` when its tags name one of the accounts given, which
 * are the party's own; the mark sorts and hints and never judges the
 * picture.
 *
 * **Example** (Show no tiles for no posts)
 *
 * ```ts import.meta.vitest name="Show no tiles for no posts"
 * import { tilesOf } from "@/client/View"
 *
 * tilesOf([], []) // => []
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const tilesOf: {
  (own: ReadonlyArray<Ids.AccountId>): (posts: ReadonlyArray<StoredPost>) => ReadonlyArray<Tile>;
  (posts: ReadonlyArray<StoredPost>, own: ReadonlyArray<Ids.AccountId>): ReadonlyArray<Tile>;
} = dual(
  2,
  (posts: ReadonlyArray<StoredPost>, own: ReadonlyArray<Ids.AccountId>): ReadonlyArray<Tile> =>
    A.flatMap(posts, (post) =>
      A.map(post.slots, (slot) =>
        Tile.make({
          post: post.id,
          ordinal: slot.ordinal,
          kind: slot.kind,
          asset: slot.asset,
          address: postAddress(post.source),
          publishedAt: post.publishedAt,
          taggedHere: A.some(slot.tags, ({ account }) => A.containsWith(sameAccount)(own, account)),
        })
      )
    )
);

const suggestionName = SuggestionStanding.match({
  proposed: () => "Suggested",
  confirmed: () => "Suggested, kept",
  dismissed: () => "Suggested, turned down",
});

/**
 * Says why a party and an account are linked.
 *
 * **Example** (Name a declared link)
 *
 * ```ts import.meta.vitest name="Name a declared link"
 * import { basisName } from "@/client/View"
 * import { LinkBasis } from "@/core/link"
 * import * as DateTime from "effect/DateTime"
 *
 * basisName(LinkBasis.cases.declared.make({ at: DateTime.makeUnsafe(0) })) // => "Declared"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const basisName: (basis: LinkBasis) => string = LinkBasis.match({
  declared: () => "Declared",
  suggested: ({ standing }) => suggestionName(standing),
});

/**
 * The name of a party among the parties kept, or its number when it is not
 * among them.
 *
 * **Example** (Name a party the list does not hold)
 *
 * ```ts import.meta.vitest name="Name a party the list does not hold"
 * import { partyName } from "@/client/View"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * partyName([], PartyId.make(4)) // => "Party 4"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const partyName: {
  (party: PartyId): (kept: ReadonlyArray<PartyProfile>) => string;
  (kept: ReadonlyArray<PartyProfile>, party: PartyId): string;
} = dual(2, (kept: ReadonlyArray<PartyProfile>, party: PartyId): string =>
  pipe(
    A.findFirst(kept, (profile) => Equal.equals(PartyProfile.id(profile), party)),
    O.match({ onNone: () => `Party ${party}`, onSome: ({ party: held }) => held.label })
  )
);

/**
 * Orders the reference images now held the way they were shown before:
 * images already on screen keep their places, new ones go last in the order
 * given, and dropped ones leave.
 *
 * **Details**
 *
 * Making an image canonical then moves only its badge, never the tiles under
 * the pointer.
 *
 * **Example** (Keep tiles in place when the canonical image changes)
 *
 * ```ts import.meta.vitest name="Keep tiles in place when the canonical image changes"
 * import { steadyOrder } from "@/client/View"
 *
 * steadyOrder(["a", "b"], ["b", "a", "c"]) // => ["a", "b", "c"]
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const steadyOrder: {
  <A>(now: ReadonlyArray<A>): (before: ReadonlyArray<A>) => ReadonlyArray<A>;
  <A>(before: ReadonlyArray<A>, now: ReadonlyArray<A>): ReadonlyArray<A>;
} = dual(
  2,
  <A>(before: ReadonlyArray<A>, now: ReadonlyArray<A>): ReadonlyArray<A> =>
    A.appendAll(
      A.filter(before, (held) => A.contains(now, held)),
      A.filter(now, (held) => !A.contains(before, held))
    )
);
