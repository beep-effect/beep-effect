/**
 * Duplicates: the near-identical copies among a party's pictures, with where
 * each copy is posted and how it stands in the party's review.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import { Account } from "./account.ts";
import { ImageAsset } from "./asset.ts";
import { Judgement, Verdict } from "./depiction.ts";
import { PostLocatorFromUrl } from "./locator.ts";
import { Ordinal, PostId } from "./post.ts";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { PartyNotFound } from "./party.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/duplicate");

/**
 * **Details**
 *
 * `order` puts the newest post first and posts with no publication instant
 * last.
 *
 * **Example** (Say where a copy is posted)
 *
 * ```ts import.meta.vitest name="Say where a copy is posted"
 * import { AssetUse } from "@/core/duplicate"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const use = S.decodeUnknownOption(AssetUse)({
 *   post: "post:1",
 *   source: "https://www.instagram.com/p/CxYz_12-aa",
 *   author: { id: "party-acct:instagram:1", platform: "instagram", identity: { by: "handle", handle: "poster" } },
 *   slot: 2,
 * })
 * O.map(use, ({ slot }) => slot) // => O.some(2)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AssetUse extends S.Opaque<AssetUse, { readonly brand: unique symbol }>()(
  S.Struct({
    post: PostId,
    source: PostLocatorFromUrl.pipe(S.annotateKey({ description: "Address of the post." })),
    author: Account,
    slot: Ordinal,
    publishedAt: S.DateTimeUtcFromMillis.pipe(
      S.annotateKey({ description: "Publication instant of the post." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
  }).pipe($I.annoteSchema("AssetUse", { description: "One slot of one stored post that holds a file." }))
) {
  static readonly order: Order.Order<AssetUse> = Order.mapInput(
    Order.flip(O.makeOrder(DateTime.Order)),
    ({ publishedAt }: AssetUse) => publishedAt
  );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AssetUse {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly author: Account.Encoded;
    readonly post: string;
    readonly publishedAt?: number;
    readonly slot: number;
    readonly source: PostLocatorFromUrl.Encoded;
  }
}

/**
 * **Details**
 *
 * `uses` lists every stored post slot holding the file, newest post first,
 * whoever posted it; `judgement` is the party's verdict on the file, if any.
 *
 * **Example** (Count the posts that hold a copy)
 *
 * ```ts import.meta.vitest name="Count the posts that hold a copy"
 * import { HeldCopy } from "@/core/duplicate"
 *
 * HeldCopy.posts({ uses: [] }) // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HeldCopy extends S.Opaque<HeldCopy, { readonly brand: unique symbol }>()(
  S.Struct({
    asset: ImageAsset,
    uses: S.Array(AssetUse).pipe(S.annotateKey({ description: "Every stored slot that holds the file." })),
    judgement: Judgement.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("HeldCopy", { description: "One copy of a duplicated picture, its uses and verdict." }))
) {
  static readonly posts = ({ uses }: Pick<HeldCopy, "uses">): number =>
    A.length(A.dedupe(A.map(uses, ({ post }) => post)));
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace HeldCopy {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly asset: ImageAsset.Encoded;
    readonly judgement?: Judgement.Encoded;
    readonly uses: ReadonlyArray<AssetUse.Encoded>;
  }
}

/**
 * **Details**
 *
 * The verdict every judged copy of a group shares, and the copies still
 * unjudged that would take it. It exists only when at least one copy is
 * judged, every judged copy agrees and at least one copy is unjudged.
 *
 * **Example** (Carry a verdict to one copy)
 *
 * ```ts import.meta.vitest name="Carry a verdict to one copy"
 * import { GroupVerdict } from "@/core/duplicate"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * GroupVerdict.make({ verdict: "depicted", assets: [asset] }).verdict // => "depicted"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GroupVerdict extends S.Opaque<GroupVerdict, { readonly brand: unique symbol }>()(
  S.Struct({
    verdict: Verdict,
    assets: S.NonEmptyArray(Sha256.Sha256Hex).pipe(
      S.annotateKey({ description: "The unjudged copies the verdict would be applied to." })
    ),
  }).pipe($I.annoteSchema("GroupVerdict", { description: "A verdict a group's judged copies agree on." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace GroupVerdict {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly assets: readonly [string, ...Array<string>];
    readonly verdict: Verdict.Encoded;
  }
}

/**
 * **Details**
 *
 * The lead is the best-quality copy, as in `NearGroup`; nothing is
 * discarded. `agreed` reads the verdict an explicit "apply to group" would
 * carry, and never applies it.
 *
 * **Example** (Find nothing to apply when no copy is judged)
 *
 * ```ts import.meta.vitest name="Find nothing to apply when no copy is judged"
 * import { DuplicateGroup } from "@/core/duplicate"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as O from "effect/Option"
 *
 * const id = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const copy = { asset: { id }, judgement: O.none() }
 * O.isNone(DuplicateGroup.agreed({ lead: copy, members: [copy] })) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DuplicateGroup extends S.Opaque<DuplicateGroup, { readonly brand: unique symbol }>()(
  S.Struct({
    lead: HeldCopy,
    members: S.NonEmptyArray(HeldCopy).pipe(S.annotateKey({ description: "The other copies." })),
  }).pipe($I.annoteSchema("DuplicateGroup", { description: "Copies judged to be the same picture, in detail." }))
) {
  static readonly copies = <Copy>({
    lead,
    members,
  }: {
    readonly lead: Copy;
    readonly members: A.NonEmptyReadonlyArray<Copy>;
  }): A.NonEmptyReadonlyArray<Copy> => A.prepend(members, lead);

  static readonly agreed = (group: {
    readonly lead: Pick<HeldCopy, "judgement"> & { readonly asset: Pick<ImageAsset, "id"> };
    readonly members: A.NonEmptyReadonlyArray<Pick<HeldCopy, "judgement"> & { readonly asset: Pick<ImageAsset, "id"> }>;
  }): O.Option<GroupVerdict> => {
    const copies = DuplicateGroup.copies(group);
    const verdicts = A.dedupe(A.getSomes(A.map(copies, ({ judgement }) => O.map(judgement, ({ verdict }) => verdict))));
    const open = A.map(
      A.filter(copies, ({ judgement }) => O.isNone(judgement)),
      ({ asset }) => asset.id
    );
    return A.isReadonlyArrayNonEmpty(open) && A.length(verdicts) === 1
      ? O.map(A.head(verdicts), (verdict) => GroupVerdict.make({ verdict, assets: open }))
      : O.none();
  };
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace DuplicateGroup {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly lead: HeldCopy.Encoded;
    readonly members: readonly [HeldCopy.Encoded, ...Array<HeldCopy.Encoded>];
  }
}

/**
 * **Details**
 *
 * `groups` reads the party's near-duplicate groups, each copy with its
 * stored uses and the party's verdict on it.
 *
 * **Example** (Read a party's duplicates)
 *
 * ```ts import.meta.vitest name="Read a party's duplicates"
 * import { Duplicates } from "@/core/duplicate"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const groups = Duplicates.use((duplicates) => duplicates.groups(PartyId.make(1)))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Duplicates extends Context.Service<
  Duplicates,
  {
    readonly groups: (party: PartyId) => Effect.Effect<ReadonlyArray<DuplicateGroup>, PartyNotFound | StorageFailed>;
  }
>()($I`Duplicates`) {}
