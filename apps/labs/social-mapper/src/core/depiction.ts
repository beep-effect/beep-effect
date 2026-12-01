/**
 * Depictions: whether a party appears in an asset, as a person or a model
 * judged it, and the queue the operator judges from.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Confidence } from "@beep/epistemics/Confidence";
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { Account } from "./account.ts";
import { MediaKind } from "./content.ts";
import { PostLocatorFromUrl } from "./locator.ts";
import { Ordinal, PostId } from "./post.ts";
import { SurfaceKey } from "./surface.ts";
import type * as HashMap from "effect/HashMap";
import type { AssetNotFound } from "./asset.ts";
import type { PartyNotFound } from "./party.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/depiction");

/**
 * **Details**
 *
 * An asset nobody has judged has no depiction at all; "unjudged" is the
 * absence of one, never a stored verdict.
 *
 * **Example** (Exclude an image)
 *
 * ```ts import.meta.vitest name="Exclude an image"
 * import { Verdict } from "@/core/depiction"
 *
 * Verdict.is.absent("absent") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Verdict = LiteralKit(["depicted", "absent"]).pipe(
  $I.annoteSchema("Verdict", { description: "Whether the party appears in the asset." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Verdict = typeof Verdict.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Verdict {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = "depicted" | "absent";
}

const ProducerKind = LiteralKit(["human", "model"]).pipe(
  $I.annoteSchema("ProducerKind", { description: "Whether the operator or a model reached a verdict." })
);

const judgedAt = S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the verdict was reached." }));

class HumanProducer extends S.Opaque<HumanProducer, { readonly brand: unique symbol }>()(
  S.Struct({ by: S.tag("human"), at: judgedAt }).pipe(
    $I.annoteSchema("HumanProducer", { description: "The operator judged the asset." })
  )
) {}

declare namespace HumanProducer {
  export interface Encoded {
    readonly at: number;
    readonly by: "human";
  }
}

class ModelProducer extends S.Opaque<ModelProducer, { readonly brand: unique symbol }>()(
  S.Struct({
    by: S.tag("model"),
    model: S.NonEmptyString.pipe(S.annotateKey({ description: "Name of the model that judged." })),
    version: S.NonEmptyString.pipe(S.annotateKey({ description: "Version of the model or of its weights." })),
    confidence: Confidence,
    at: judgedAt,
  }).pipe($I.annoteSchema("ModelProducer", { description: "A model judged the asset, with its confidence." }))
) {}

declare namespace ModelProducer {
  export interface Encoded {
    readonly at: number;
    readonly by: "model";
    readonly confidence: number;
    readonly model: string;
    readonly version: string;
  }
}

/**
 * **Details**
 *
 * A tag is never a producer: a tag naming the party sorts the image up the
 * review queue and nothing more.
 *
 * **Example** (Record a model's verdict with its confidence)
 *
 * ```ts import.meta.vitest name="Record a model's verdict with its confidence"
 * import { Producer } from "@/core/depiction"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const producer = S.decodeUnknownOption(Producer)({ by: "model", model: "arcface", version: "r100", confidence: 0.92, at: 0 })
 * O.map(producer, Producer.guards.model) // => O.some(true)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Producer = ProducerKind.mapMembers(() => Tuple.make(HumanProducer, ModelProducer)).pipe(
  S.toTaggedUnion("by"),
  $I.annoteSchema("Producer", { description: "Who reached a verdict, discriminated by `by`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Producer = typeof Producer.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Producer {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = HumanProducer.Encoded | ModelProducer.Encoded;
}

/**
 * **Example** (Keep an image the operator judged)
 *
 * ```ts import.meta.vitest name="Keep an image the operator judged"
 * import { Judgement, Producer } from "@/core/depiction"
 * import * as DateTime from "effect/DateTime"
 *
 * const kept = Judgement.make({ verdict: "depicted", producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }) })
 * kept.verdict // => "depicted"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Judgement extends S.Opaque<Judgement, { readonly brand: unique symbol }>()(
  S.Struct({ verdict: Verdict, producer: Producer }).pipe(
    $I.annoteSchema("Judgement", { description: "A verdict and who reached it." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Judgement {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly producer: Producer.Encoded;
    readonly verdict: Verdict.Encoded;
  }
}

/**
 * **Details**
 *
 * One depiction per party and asset, so a judgement carries to every slot
 * the asset appears in. A later judgement replaces an earlier one.
 *
 * **Example** (Judge an asset by hand)
 *
 * ```ts import.meta.vitest name="Judge an asset by hand"
 * import { Depiction, Judgement, Producer } from "@/core/depiction"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as DateTime from "effect/DateTime"
 *
 * const depiction = Depiction.make({
 *   party: PartyId.make(1),
 *   asset: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   judgement: Judgement.make({ verdict: "absent", producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }) }),
 * })
 * depiction.judgement.verdict // => "absent"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Depiction extends S.Opaque<Depiction, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    asset: Sha256.Sha256Hex,
    judgement: Judgement,
  }).pipe($I.annoteSchema("Depiction", { description: "The judgement of whether one party appears in one asset." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Depiction {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly asset: string;
    readonly judgement: Judgement.Encoded;
    readonly party: number;
  }
}

const newestFirst = Order.flip(O.makeOrder(DateTime.Order));

/**
 * **Details**
 *
 * The reasons run from strongest to weakest: the picture itself carries a
 * tag naming one of the party's accounts, another picture of its post does,
 * the post credits one of them as a co-author, it was found on the tagged
 * tab of one, one of them posted it, or it was found on another listing of
 * one. None of them is a verdict.
 *
 * **Example** (Name the strongest reason)
 *
 * ```ts import.meta.vitest name="Name the strongest reason"
 * import { ReviewHint } from "@/core/depiction"
 *
 * ReviewHint.Enum.taggedHere // => "taggedHere"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ReviewHint = LiteralKit([
  "taggedHere",
  "taggedInPost",
  "coauthor",
  "taggedTab",
  "ownPost",
  "ownListing",
]).pipe(
  $I.annoteSchema("ReviewHint", { description: "Why a picture is in a party's review, strongest reason first." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type ReviewHint = typeof ReviewHint.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewHint {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = "taggedHere" | "taggedInPost" | "coauthor" | "taggedTab" | "ownPost" | "ownListing";
}

const hintOrder: Order.Order<ReviewHint> = Order.mapInput(Order.Number, (hint: ReviewHint) =>
  O.getOrElse(
    A.findFirstIndex(ReviewHint.literals, (held) => held === hint),
    () => A.length(ReviewHint.literals)
  )
);

/**
 * **Details**
 *
 * `foundOn` is the listing of one of the party's accounts the post was found
 * on, when it was found on one. `order` puts the strongest hint first, then
 * the newest post.
 *
 * **Example** (Say where a picture was posted)
 *
 * ```ts import.meta.vitest name="Say where a picture was posted"
 * import { ReviewSource } from "@/core/depiction"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const source = S.decodeUnknownOption(ReviewSource)({
 *   post: "post:1",
 *   source: "https://www.instagram.com/p/CxYz_12-aa",
 *   author: { id: "party-acct:instagram:1", platform: "instagram", identity: { by: "handle", handle: "poster" } },
 *   slot: 0,
 *   hint: "taggedTab",
 * })
 * O.map(source, ({ hint }) => hint) // => O.some("taggedTab")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewSource extends S.Opaque<ReviewSource, { readonly brand: unique symbol }>()(
  S.Struct({
    post: PostId,
    source: PostLocatorFromUrl.pipe(S.annotateKey({ description: "Address of the post." })),
    author: Account,
    slot: Ordinal,
    hint: ReviewHint,
    foundOn: SurfaceKey.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    publishedAt: S.DateTimeUtcFromMillis.pipe(
      S.annotateKey({ description: "Publication instant of the post." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
  }).pipe($I.annoteSchema("ReviewSource", { description: "One place a reviewed picture appears, and why." }))
) {
  static readonly order: Order.Order<ReviewSource> = Order.combine(
    Order.mapInput(hintOrder, ({ hint }: ReviewSource) => hint),
    Order.mapInput(newestFirst, ({ publishedAt }: ReviewSource) => publishedAt)
  );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewSource {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly author: Account.Encoded;
    readonly foundOn?: SurfaceKey.Encoded;
    readonly hint: ReviewHint.Encoded;
    readonly post: string;
    readonly publishedAt?: number;
    readonly slot: number;
    readonly source: PostLocatorFromUrl.Encoded;
  }
}

/**
 * **Example** (Show only what is still to judge)
 *
 * ```ts import.meta.vitest name="Show only what is still to judge"
 * import { ReviewState } from "@/core/depiction"
 *
 * ReviewState.is.unjudged("unjudged") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ReviewState = LiteralKit(["unjudged", "depicted", "absent"]).pipe(
  $I.annoteSchema("ReviewState", { description: "Where a reviewed picture stands: not yet judged, or its verdict." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type ReviewState = typeof ReviewState.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewState {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = "unjudged" | "depicted" | "absent";
}

/**
 * **Details**
 *
 * An item is one saved file. Its sources are every slot of the party's
 * review that holds it, strongest hint first, so a picture posted twice is
 * judged once. `order` puts the item with the strongest first source first,
 * then the newest, then the lower file hash, so two reads list the same
 * items in the same order.
 *
 * **Example** (Read the state of an unjudged picture)
 *
 * ```ts import.meta.vitest name="Read the state of an unjudged picture"
 * import { ReviewItem } from "@/core/depiction"
 * import * as O from "effect/Option"
 *
 * ReviewItem.state({ judgement: O.none() }) // => "unjudged"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewItem extends S.Opaque<ReviewItem, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The saved file the verdict is about." })),
    kind: MediaKind,
    sources: S.NonEmptyArray(ReviewSource).pipe(
      S.annotateKey({ description: "Every slot of the review that holds the file, strongest hint first." })
    ),
    judgement: Judgement.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("ReviewItem", { description: "One picture of a party's review and its current judgement." }))
) {
  static readonly state = ({ judgement }: Pick<ReviewItem, "judgement">): ReviewState =>
    O.match(judgement, { onNone: () => "unjudged", onSome: ({ verdict }) => verdict });

  static readonly lead = ({ sources }: ReviewItem): ReviewSource => A.headNonEmpty(sources);

  static readonly order: Order.Order<ReviewItem> = Order.combine(
    Order.mapInput(ReviewSource.order, ReviewItem.lead),
    Order.mapInput(Order.String, ({ asset }: ReviewItem) => asset)
  );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewItem {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly asset: string;
    readonly judgement?: Judgement.Encoded;
    readonly kind: MediaKind.Encoded;
    readonly party: number;
    readonly sources: readonly [ReviewSource.Encoded, ...Array<ReviewSource.Encoded>];
  }
}

/**
 * **Example** (Count a party's review)
 *
 * ```ts import.meta.vitest name="Count a party's review"
 * import { ReviewTally } from "@/core/depiction"
 * import * as O from "effect/Option"
 *
 * ReviewTally.of([{ judgement: O.none() }]).unjudged // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewTally extends S.Opaque<ReviewTally, { readonly brand: unique symbol }>()(
  S.Struct({
    unjudged: S.Natural.pipe(S.annotateKey({ description: "Pictures nobody has judged." })),
    depicted: S.Natural.pipe(S.annotateKey({ description: "Pictures judged to show the party." })),
    absent: S.Natural.pipe(S.annotateKey({ description: "Pictures judged not to show the party." })),
  }).pipe($I.annoteSchema("ReviewTally", { description: "How many pictures of a party's review stand where." }))
) {
  static readonly of = (items: ReadonlyArray<Pick<ReviewItem, "judgement">>): ReviewTally => {
    const count = (state: ReviewState) => A.length(A.filter(items, (item) => ReviewItem.state(item) === state));
    return ReviewTally.make({ unjudged: count("unjudged"), depicted: count("depicted"), absent: count("absent") });
  };
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewTally {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly absent: number;
    readonly depicted: number;
    readonly unjudged: number;
  }
}

/**
 * **Example** (Ask for the first page of unjudged pictures)
 *
 * ```ts import.meta.vitest name="Ask for the first page of unjudged pictures"
 * import { ReviewWindow } from "@/core/depiction"
 *
 * ReviewWindow.make({ state: "unjudged", offset: 0, limit: 48 }).limit // => 48
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewWindow extends S.Opaque<ReviewWindow, { readonly brand: unique symbol }>()(
  S.Struct({
    state: ReviewState,
    offset: S.Natural.pipe(S.annotateKey({ description: "Items of the state to skip, in review order." })),
    limit: S.Int.check(S.isBetween({ minimum: 1, maximum: 200 })).pipe(
      S.annotateKey({ description: "Most items to return." })
    ),
  }).pipe($I.annoteSchema("ReviewWindow", { description: "One page of a party's review, of one state." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewWindow {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly limit: number;
    readonly offset: number;
    readonly state: ReviewState.Encoded;
  }
}

/**
 * **Details**
 *
 * `total` counts every item of the window's state, so a reader knows whether
 * more pages follow.
 *
 * **Example** (Read an empty page)
 *
 * ```ts import.meta.vitest name="Read an empty page"
 * import { ReviewPage } from "@/core/depiction"
 *
 * ReviewPage.make({ items: [], total: 0 }).total // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewPage extends S.Opaque<ReviewPage, { readonly brand: unique symbol }>()(
  S.Struct({
    items: S.Array(ReviewItem),
    total: S.Natural.pipe(S.annotateKey({ description: "Items of the requested state in the whole review." })),
  }).pipe($I.annoteSchema("ReviewPage", { description: "One page of a party's review." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReviewPage {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly items: ReadonlyArray<ReviewItem.Encoded>;
    readonly total: number;
  }
}

/**
 * **Details**
 *
 * `judge` stores a human's or a model's verdict; `clear` returns the asset to
 * unjudged. `queue` reads one page of a party's review in `ReviewItem.order`,
 * `tally` counts the whole review by state, and `judgements` reads every
 * verdict on file for a party.
 *
 * **Example** (Read the first page of a party's review)
 *
 * ```ts import.meta.vitest name="Read the first page of a party's review"
 * import { Depictions, ReviewWindow } from "@/core/depiction"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const page = Depictions.use((depictions) =>
 *   depictions.queue(PartyId.make(1), ReviewWindow.make({ state: "unjudged", offset: 0, limit: 48 }))
 * )
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Depictions extends Context.Service<
  Depictions,
  {
    readonly judge: (depiction: Depiction) => Effect.Effect<void, PartyNotFound | AssetNotFound | StorageFailed>;
    readonly clear: (party: PartyId, asset: Sha256.Sha256Hex) => Effect.Effect<void, StorageFailed>;
    readonly queue: (party: PartyId, window: ReviewWindow) => Effect.Effect<ReviewPage, PartyNotFound | StorageFailed>;
    readonly tally: (party: PartyId) => Effect.Effect<ReviewTally, PartyNotFound | StorageFailed>;
    readonly judgements: (party: PartyId) => Effect.Effect<HashMap.HashMap<Sha256.Sha256Hex, Judgement>, StorageFailed>;
  }
>()($I`Depictions`) {}
