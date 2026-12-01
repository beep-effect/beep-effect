/**
 * Stored posts: who wrote them, where they were found, and the media slots
 * that point at saved files.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { listed, MediaKind, Point } from "./content.ts";
import { AccountEdge } from "./edge.ts";
import { absentKey, PostLocatorFromUrl } from "./locator.ts";
import { SurfaceKey } from "./surface.ts";
import type * as O from "effect/Option";
import type * as Stream from "effect/Stream";
import type { AccountNotFound, AccountUnresolved } from "./account.ts";
import type { Post } from "./content.ts";
import type { Relation } from "./edge.ts";
import type { StorageFailed } from "./storage.ts";
import type { Surface } from "./surface.ts";

const $I = $SocialMapperId.create("core/post");

/**
 * **Example** (Accept a stored post id)
 *
 * ```ts import.meta.vitest name="Accept a stored post id"
 * import { PostId } from "@/core/post"
 * import * as S from "effect/Schema"
 *
 * S.is(PostId)("post:1") // => true
 * S.is(PostId)("1") // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PostId = S.String.check(
  S.isPattern(
    /^post:\S+$/,
    $I.annote("PostIdPattern", {
      title: "Stored post id",
      description: "An id with the post: scheme.",
      message: 'Expected an id of the form "post:<value>".',
    })
  )
).pipe(S.brand("PostId"), $I.annoteSchema("PostId", { description: "The lab's own id of one stored post." }));

/**
 * @category type-level
 * @since 0.0.0
 */
export type PostId = typeof PostId.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PostId {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = string;
}

/**
 * **Example** (Number the first slot of a gallery)
 *
 * ```ts import.meta.vitest name="Number the first slot of a gallery"
 * import { Ordinal } from "@/core/post"
 * import * as S from "effect/Schema"
 *
 * S.is(Ordinal)(0) // => true
 * S.is(Ordinal)(-1) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Ordinal = S.Natural.pipe(
  $I.annoteSchema("Ordinal", {
    description: "Position of a media slot in its post, from zero, in the order the site shows the gallery.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Ordinal = typeof Ordinal.Type;

/**
 * **Details**
 *
 * A tag is a hint for the review queue and never a verdict: it writes no
 * depiction.
 *
 * **Example** (Tag an account at a point of an image)
 *
 * ```ts import.meta.vitest name="Tag an account at a point of an image"
 * import { Point } from "@/core/content"
 * import { SlotTag } from "@/core/post"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as O from "effect/Option"
 *
 * const tag = SlotTag.make({ account: Ids.AccountId.make("party-acct:1"), position: O.some(Point.make({ x: 0.4, y: 0.6 })) })
 * O.isSome(tag.position) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SlotTag extends S.Opaque<SlotTag, { readonly brand: unique symbol }>()(
  S.Struct({
    account: Ids.AccountId.pipe(S.annotateKey({ description: "Account tagged on the slot." })),
    position: Point.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("SlotTag", { description: "An account tagged on one media slot." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SlotTag {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: string;
    readonly position?: Point.Encoded;
  }
}

/**
 * **Details**
 *
 * A slot is a place in a post's gallery and the asset is the file saved for
 * it: two slots of two posts that show the same file point at one asset.
 * `asset` is absent until the file is saved.
 *
 * **Example** (Describe a slot whose file is not saved yet)
 *
 * ```ts import.meta.vitest name="Describe a slot whose file is not saved yet"
 * import { MediaSlot } from "@/core/post"
 * import * as O from "effect/Option"
 *
 * const slot = MediaSlot.make({ ordinal: 0, kind: "image" })
 * O.isNone(slot.asset) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MediaSlot extends S.Opaque<MediaSlot, { readonly brand: unique symbol }>()(
  S.Struct({
    ordinal: Ordinal,
    media: absentKey(Identifier.IdentifierValue, "Identifier the site gives the media item, when it gives one."),
    kind: MediaKind,
    tags: listed(SlotTag, "Accounts tagged on this slot."),
    asset: absentKey(Sha256.Sha256Hex, "SHA-256 of the saved file, once it is saved."),
  }).pipe($I.annoteSchema("MediaSlot", { description: "One place in a post's gallery." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace MediaSlot {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly asset?: string;
    readonly kind: MediaKind.Encoded;
    readonly media?: string;
    readonly ordinal: number;
    readonly tags?: ReadonlyArray<SlotTag.Encoded>;
  }
}

const inGalleryOrder = S.makeFilter(
  (slots: ReadonlyArray<MediaSlot>) => A.every(slots, ({ ordinal }, index) => ordinal === index),
  $I.annote("SlotsInGalleryOrder", {
    title: "Slots in gallery order",
    description: "The slots of a post are numbered from zero with no gap, in the order they are listed.",
    message: "Expected slot ordinals 0, 1, 2 and so on, in order.",
  })
);

const sameAccount = S.toEquivalence(Ids.AccountId);

/**
 * **Details**
 *
 * The author, co-authors, mentions and tags are accounts the lab holds, with
 * or without a party. `discoveredOn` names every surface a crawl found the
 * post on, so a post found on someone else's tagged tab is still filed under
 * its author.
 *
 * **Example** (List the accounts tagged across a gallery)
 *
 * ```ts import.meta.vitest name="List the accounts tagged across a gallery"
 * import { StoredPost } from "@/core/post"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const post = S.decodeUnknownOption(StoredPost)({
 *   id: "post:1",
 *   source: "https://www.instagram.com/p/CxYz_12-ab",
 *   author: "party-acct:author",
 *   observedAt: 0,
 *   slots: [
 *     { ordinal: 0, kind: "image" },
 *     { ordinal: 1, kind: "image", tags: [{ account: "party-acct:friend" }] },
 *   ],
 * })
 * O.map(post, (p) => A.length(StoredPost.tagged(p))) // => O.some(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StoredPost extends S.Opaque<StoredPost, { readonly brand: unique symbol }>()(
  S.Struct({
    id: PostId,
    source: PostLocatorFromUrl.pipe(S.annotateKey({ description: "Where the post is fetched from again." })),
    native: absentKey(Identifier.IdentifierValue, "Identifier the site gives the post, where it differs from its URL."),
    author: Ids.AccountId.pipe(S.annotateKey({ description: "Account that published the post." })),
    collaborators: listed(Ids.AccountId, "Accounts credited as co-authors."),
    mentions: listed(Ids.AccountId, "Accounts named in the caption."),
    discoveredOn: listed(SurfaceKey, "Surfaces a crawl found the post on."),
    publishedAt: absentKey(S.DateTimeUtcFromMillis, "Publication instant."),
    observedAt: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the post was last read." })),
    slots: S.Array(MediaSlot).pipe(
      S.check(inGalleryOrder),
      S.annotateKey({ description: "Media slots in gallery order." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("StoredPost", { description: "One post as the lab keeps it." }))
) {
  static readonly tagged = ({ slots }: StoredPost): ReadonlyArray<Ids.AccountId> =>
    A.dedupeWith(
      A.flatMap(slots, ({ tags }) => A.map(tags, ({ account }) => account)),
      sameAccount
    );

  static readonly slot = ({ slots }: StoredPost, ordinal: Ordinal): O.Option<MediaSlot> => A.get(slots, ordinal);

  static readonly edges = (post: StoredPost): ReadonlyArray<AccountEdge> => {
    const toward = (relation: Relation) => (accounts: ReadonlyArray<Ids.AccountId>) =>
      A.map(
        A.filter(A.dedupeWith(accounts, sameAccount), (to) => !sameAccount(to, post.author)),
        (to) => AccountEdge.make({ from: post.author, to, relation, observedAt: post.observedAt })
      );
    return A.flatten([
      toward("tagged")(StoredPost.tagged(post)),
      toward("mentioned")(post.mentions),
      toward("collaborated")(post.collaborators),
    ]);
  };
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace StoredPost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly author: string;
    readonly collaborators?: ReadonlyArray<string>;
    readonly discoveredOn?: ReadonlyArray<SurfaceKey.Encoded>;
    readonly id: string;
    readonly mentions?: ReadonlyArray<string>;
    readonly native?: string;
    readonly observedAt: number;
    readonly publishedAt?: number;
    readonly slots?: ReadonlyArray<MediaSlot.Encoded>;
    readonly source: PostLocatorFromUrl.Encoded;
  }
}

/**
 * **Example** (Report a slot a post does not have)
 *
 * ```ts import.meta.vitest name="Report a slot a post does not have"
 * import { PostId, SlotNotFound } from "@/core/post"
 *
 * const error = SlotNotFound.make({ post: PostId.make("post:1"), ordinal: 3 })
 * error.ordinal // => 3
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class SlotNotFound extends S.TaggedError<SlotNotFound, { readonly brand: unique symbol }>($I`SlotNotFound`)(
  "SlotNotFound",
  { post: PostId, ordinal: Ordinal },
  $I.annoteError<SlotNotFound>("SlotNotFound", { description: "No stored post holds a slot at this ordinal." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SlotNotFound {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "SlotNotFound";
    readonly ordinal: number;
    readonly post: string;
  }
}

/**
 * **Details**
 *
 * `record` is where a crawl writes what a reader decoded: it observes the
 * author, co-authors, mentions and tags as accounts, adds the surface to the
 * post's `discoveredOn`, and keeps the assets of slots already saved. Edges
 * are read from stored posts and are never written. `touching` reads every
 * post a set of accounts published, is credited on, is tagged in or was found
 * on; `holding` reads every post with a slot that holds an asset.
 *
 * **Example** (Read the surfaces of an account)
 *
 * ```ts import.meta.vitest name="Read the surfaces of an account"
 * import { Posts } from "@/core/post"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as Effect from "effect/Effect"
 *
 * const surfaces = Effect.gen(function* () {
 *   const posts = yield* Posts
 *   return yield* posts.surfaces(Ids.AccountId.make("party-acct:1"))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Posts extends Context.Service<
  Posts,
  {
    readonly surfaces: (account: Ids.AccountId) => Effect.Effect<ReadonlyArray<Surface>, StorageFailed>;
    readonly surface: (key: SurfaceKey) => Effect.Effect<O.Option<Surface>, StorageFailed>;
    readonly putSurface: (surface: Surface) => Effect.Effect<void, AccountNotFound | StorageFailed>;
    readonly record: (
      on: SurfaceKey,
      post: Post
    ) => Effect.Effect<StoredPost, AccountNotFound | AccountUnresolved | StorageFailed>;
    readonly post: (id: PostId) => Effect.Effect<O.Option<StoredPost>, StorageFailed>;
    readonly postsOn: (key: SurfaceKey) => Stream.Stream<StoredPost, StorageFailed>;
    readonly edges: (account: Ids.AccountId) => Stream.Stream<AccountEdge, StorageFailed>;
    readonly touching: (
      accounts: ReadonlyArray<Ids.AccountId>
    ) => Effect.Effect<ReadonlyArray<StoredPost>, StorageFailed>;
    readonly holding: (asset: Sha256.Sha256Hex) => Effect.Effect<ReadonlyArray<StoredPost>, StorageFailed>;
  }
>()($I`Posts`) {}
