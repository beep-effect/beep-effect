/**
 * Depictions: whether a party appears in an asset, as a person or a model
 * judged it, and the queue the operator judges from.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Confidence } from "@beep/epistemics/Confidence";
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { MediaKind } from "./content.ts";
import { Ordinal, PostId } from "./post.ts";
import type * as Stream from "effect/Stream";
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

const taggedFirst = Order.flip(Order.Boolean);

const newestFirst = Order.flip(O.makeOrder(DateTime.Order));

/**
 * **Details**
 *
 * An item is one saved slot of a post whose author is not linked to the
 * party, where the post tags one of the party's accounts or was found on the
 * tagged tab of one. `linked` is that account. `taggedHere` says whether this
 * slot, and not merely the post, carries the party's tag. Items with
 * `taggedHere` come first in `order`, then the newest.
 *
 * **Example** (Put a slot tagged with the party first)
 *
 * ```ts import.meta.vitest name="Put a slot tagged with the party first"
 * import { ReviewItem } from "@/core/depiction"
 * import { PostId } from "@/core/post"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as A from "effect/Array"
 *
 * const item = (slot: number, taggedHere: boolean) =>
 *   ReviewItem.make({
 *     party: PartyId.make(1),
 *     post: PostId.make("post:1"),
 *     author: Ids.AccountId.make("party-acct:author"),
 *     linked: Ids.AccountId.make("party-acct:linked"),
 *     slot,
 *     kind: "image",
 *     asset: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *     taggedHere,
 *   })
 * A.map(A.sort([item(0, false), item(1, true)], ReviewItem.order), ({ slot }) => slot) // => [1, 0]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewItem extends S.Opaque<ReviewItem, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    post: PostId,
    author: Ids.AccountId.pipe(S.annotateKey({ description: "Account that published the post." })),
    linked: Ids.AccountId.pipe(
      S.annotateKey({ description: "The party's account the post tags, or on whose tagged tab it was found." })
    ),
    slot: Ordinal,
    kind: MediaKind,
    asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The saved file the verdict is about." })),
    taggedHere: S.Boolean.pipe(
      S.annotateKey({ description: "Whether this slot carries a tag naming one of the party's accounts." })
    ),
    publishedAt: S.DateTimeUtcFromMillis.pipe(
      S.annotateKey({ description: "Publication instant of the post." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    judgement: Judgement.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("ReviewItem", { description: "One image of the tagged review and its current judgement." }))
) {
  static readonly order: Order.Order<ReviewItem> = Order.combine(
    Order.mapInput(taggedFirst, ({ taggedHere }: ReviewItem) => taggedHere),
    Order.mapInput(newestFirst, ({ publishedAt }: ReviewItem) => publishedAt)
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
    readonly author: string;
    readonly judgement?: Judgement.Encoded;
    readonly kind: MediaKind.Encoded;
    readonly linked: string;
    readonly party: number;
    readonly post: string;
    readonly publishedAt?: number;
    readonly slot: number;
    readonly taggedHere: boolean;
  }
}

/**
 * **Details**
 *
 * `judge` stores a human's or a model's verdict; `clear` returns the asset to
 * unjudged. `queue` streams the review items of a party in `ReviewItem.order`.
 *
 * **Example** (Read the review queue of a party)
 *
 * ```ts import.meta.vitest name="Read the review queue of a party"
 * import { Depictions } from "@/core/depiction"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as Stream from "effect/Stream"
 *
 * const queue = Stream.unwrap(Depictions.useSync((depictions) => depictions.queue(PartyId.make(1))))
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
    readonly queue: (party: PartyId) => Stream.Stream<ReviewItem, PartyNotFound | StorageFailed>;
  }
>()($I`Depictions`) {}
