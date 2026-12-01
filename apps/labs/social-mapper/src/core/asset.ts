/**
 * Assets: each distinct file the lab holds, keyed by the SHA-256 of its
 * bytes, and the groups of near-identical pictures among them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as MimeType from "@beep/schema/MimeType";
import * as SchemaUtils from "@beep/schema/SchemaUtils";
import * as Sha256 from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import { flow, pipe } from "effect/Function";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { MediaKind } from "./content.ts";
import { Ordinal, PostId } from "./post.ts";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { PartyNotFound } from "./party.ts";
import type { SlotNotFound } from "./post.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/asset");

const perceptualBits = 144;

const pairs = (byte: number): number => byte - ((byte >> 1) & 0x55);
const quads = (byte: number): number => (byte & 0x33) + ((byte >> 2) & 0x33);
const bitsIn = flow(pairs, quads, (byte: number): number => (byte + (byte >> 4)) & 0x0f);

const hamming = (left: string, right: string): number =>
  pipe(
    Result.all([Hex.decode(left), Hex.decode(right)]),
    Result.map(([l, r]) => Num.sumAll(A.zipWith(l, r, (a, b) => bitsIn(a ^ b)))),
    Result.getOrElse(() => perceptualBits)
  );

/**
 * **Details**
 *
 * The hash is the difference hash the CLI's image curation computes: each of
 * its 144 bits compares two neighbouring pixels of a 13 by 12 greyscale
 * thumbnail. Two pictures whose hashes differ in at most `nearBits` bits are
 * near enough to group.
 *
 * **Example** (Measure how far apart two pictures are)
 *
 * ```ts import.meta.vitest name="Measure how far apart two pictures are"
 * import { PerceptualHash } from "@/core/asset"
 *
 * const a = PerceptualHash.make("000000000000000000000000000000000000")
 * const b = PerceptualHash.make("00000000000000000000000000000000000f")
 * PerceptualHash.distance(a, b) // => 4
 * PerceptualHash.near(a, b) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PerceptualHash = S.String.check(
  S.isPattern(
    /^[0-9a-f]{36}$/,
    $I.annote("PerceptualHashPattern", {
      title: "Perceptual hash",
      description: "Thirty-six lowercase hexadecimal digits, one bit per neighbouring-pixel comparison.",
      message: "Expected 36 lowercase hexadecimal digits.",
    })
  )
).pipe(
  S.brand("PerceptualHash"),
  $I.annoteSchema("PerceptualHash", {
    description: "A 144-bit difference hash of a picture, which survives re-encoding and resizing.",
  }),
  SchemaUtils.withStatics((schema) => {
    const distance = (left: typeof schema.Type, right: typeof schema.Type): number => hamming(left, right);
    return {
      nearBits: 12,
      distance,
      near: (left: typeof schema.Type, right: typeof schema.Type): boolean => distance(left, right) <= 12,
    };
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PerceptualHash = typeof PerceptualHash.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PerceptualHash {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = string;
}

const Pixels = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("Pixels", { description: "A positive length in pixels." })
);

/**
 * **Example** (Measure the area of a picture)
 *
 * ```ts import.meta.vitest name="Measure the area of a picture"
 * import { Dimensions } from "@/core/asset"
 *
 * Dimensions.area(Dimensions.make({ width: 1080, height: 1350 })) // => 1458000
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Dimensions extends S.Opaque<Dimensions, { readonly brand: unique symbol }>()(
  S.Struct({ width: Pixels, height: Pixels }).pipe(
    $I.annoteSchema("Dimensions", { description: "Width and height of a decoded file, in pixels." })
  )
) {
  static readonly area = ({ width, height }: Dimensions): number => width * height;
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Dimensions {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly height: number;
    readonly width: number;
  }
}

const storableSize = S.makeFilter(
  flow(ByteSize.toNumber, O.isSome),
  $I.annote("StorableByteSize", {
    title: "Storable byte size",
    description: "A file size the store can write back as a safe-integer byte count.",
    message: "Expected a byte count no larger than Number.MAX_SAFE_INTEGER.",
  })
);

const heldFields = {
  id: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "SHA-256 of the bytes, which is the asset's identity." })),
  bytes: S.ByteSizeFromNumber.check(storableSize).pipe(S.annotateKey({ description: "Size of the file." })),
  savedAt: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the file was first stored." })),
};

interface HeldEncoded {
  readonly bytes: number;
  readonly id: string;
  readonly savedAt: number;
}

/**
 * **Example** (Hold a picture with its perceptual hash)
 *
 * ```ts import.meta.vitest name="Hold a picture with its perceptual hash"
 * import { ImageAsset } from "@/core/asset"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const asset = S.decodeUnknownOption(ImageAsset)({
 *   kind: "image",
 *   id: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   bytes: 2048,
 *   mediaType: "image/png",
 *   dimensions: { width: 1080, height: 1350 },
 *   savedAt: 0,
 *   perceptualHash: "000000000000000000000000000000000000",
 * })
 * O.isSome(asset) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ImageAsset extends S.Opaque<ImageAsset, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("image"),
    ...heldFields,
    mediaType: MimeType.ImageMimeType,
    dimensions: Dimensions,
    perceptualHash: PerceptualHash.pipe(
      S.annotateKey({ description: "Difference hash of the decoded picture, when it could be decoded." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
  }).pipe($I.annoteSchema("ImageAsset", { description: "A held still image." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ImageAsset {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded extends HeldEncoded {
    readonly dimensions: Dimensions.Encoded;
    readonly kind: "image";
    readonly mediaType: string;
    readonly perceptualHash?: string;
  }
}

class VideoAsset extends S.Opaque<VideoAsset, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("video"),
    ...heldFields,
    mediaType: MimeType.VideoMimeType,
    dimensions: Dimensions.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("VideoAsset", { description: "A held video, grouped with others by exact hash only." }))
) {}

declare namespace VideoAsset {
  export interface Encoded extends HeldEncoded {
    readonly dimensions?: Dimensions.Encoded;
    readonly kind: "video";
    readonly mediaType: string;
  }
}

const largerFile = Order.mapInput(ByteSize.Order, ({ bytes }: ImageAsset | VideoAsset) => bytes);

/**
 * **Details**
 *
 * `quality` ranks the larger picture higher and, between two of one size, the
 * larger file: a re-encode loses detail and rarely grows.
 *
 * **Example** (Rank a larger copy above a smaller one)
 *
 * ```ts import.meta.vitest name="Rank a larger copy above a smaller one"
 * import { Asset } from "@/core/asset"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const small = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 * const large = "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb"
 * const read = S.decodeUnknownOption(Asset)
 * const copy = (id: string, width: number) =>
 *   read({ kind: "image", id, bytes: 100, mediaType: "image/jpeg", dimensions: { width, height: width }, savedAt: 0 })
 * const best = O.map(O.all([copy(small, 320), copy(large, 1080)]), (copies) => A.max(copies, Asset.quality).id)
 * best // => O.some(large)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Asset = MediaKind.mapMembers(() => Tuple.make(ImageAsset, VideoAsset)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("Asset", { description: "One distinct file the lab holds, discriminated by `kind`." }),
  SchemaUtils.withStatics((schema) => {
    const area = schema.match({
      image: ({ dimensions }) => Dimensions.area(dimensions),
      video: ({ dimensions }) => O.getOrElse(O.map(dimensions, Dimensions.area), () => 0),
    });
    return { area, quality: Order.combine(Order.mapInput(Order.Number, area), largerFile) };
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Asset = typeof Asset.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Asset {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = ImageAsset.Encoded | VideoAsset.Encoded;
}

interface GroupShape {
  readonly lead: Sha256.Sha256Hex;
  readonly members: ReadonlyArray<Sha256.Sha256Hex>;
}

const leadApart = S.makeFilter(
  ({ lead, members }: GroupShape) => A.length(A.dedupe(A.prepend(members, lead))) === A.length(members) + 1,
  $I.annote("NearGroupDistinct", {
    title: "Distinct near-group members",
    description: "Every asset of a near group appears once, and the lead is not also a member.",
    message: "Expected the lead and each member to be different assets.",
  })
);

const sameAsset = S.toEquivalence(Sha256.Sha256Hex);

/**
 * **Details**
 *
 * A group holds two or more assets judged the same picture: the lead and at
 * least one member. Nothing is discarded; the lead is the copy to show.
 *
 * **Example** (Lead a group with its best copy)
 *
 * ```ts import.meta.vitest name="Lead a group with its best copy"
 * import { Dimensions, ImageAsset, NearGroup } from "@/core/asset"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as ByteSize from "effect/ByteSize"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const small = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const large = Sha256.Sha256Hex.make("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb")
 * const copy = (id: Sha256.Sha256Hex, width: number) =>
 *   ImageAsset.make({
 *     id,
 *     bytes: ByteSize.bytes(100),
 *     mediaType: "image/jpeg",
 *     dimensions: Dimensions.make({ width, height: width }),
 *     savedAt: DateTime.makeUnsafe(0),
 *   })
 * const group = NearGroup.of([copy(small, 320), copy(large, 1080)])
 * O.map(group, ({ lead }) => lead) // => O.some(large)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NearGroup extends S.Opaque<NearGroup, { readonly brand: unique symbol }>()(
  S.Struct({
    lead: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The best-quality copy." })),
    members: S.NonEmptyArray(Sha256.Sha256Hex).pipe(S.annotateKey({ description: "The other copies." })),
  })
    .check(leadApart)
    .pipe($I.annoteSchema("NearGroup", { description: "Assets judged to be the same picture." }))
) {
  static readonly of = (assets: ReadonlyArray<ImageAsset>): O.Option<NearGroup> =>
    A.match(
      A.dedupeWith(assets, (a, b) => sameAsset(a.id, b.id)),
      {
        onEmpty: () => O.none(),
        onNonEmpty: (held) => {
          const lead = A.max(held, Asset.quality);
          return A.match(
            A.filter(
              A.map(held, ({ id }) => id),
              (id) => !sameAsset(id, lead.id)
            ),
            {
              onEmpty: () => O.none(),
              onNonEmpty: (members) => NearGroup.makeOption({ lead: lead.id, members }),
            }
          );
        },
      }
    );

  static readonly all = ({ lead, members }: NearGroup): A.NonEmptyReadonlyArray<Sha256.Sha256Hex> =>
    A.prepend(members, lead);
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace NearGroup {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly lead: string;
    readonly members: readonly [string, ...Array<string>];
  }
}

const OriginKind = LiteralKit(["slot", "upload"]).pipe(
  $I.annoteSchema("OriginKind", {
    description: "Whether bytes arrive for a media slot of a stored post or as an upload such as a reference image.",
  })
);

class SlotOrigin extends S.Opaque<SlotOrigin, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("slot"), post: PostId, ordinal: Ordinal }).pipe(
    $I.annoteSchema("SlotOrigin", { description: "Bytes saved for one media slot of a stored post." })
  )
) {}

declare namespace SlotOrigin {
  export interface Encoded {
    readonly kind: "slot";
    readonly ordinal: number;
    readonly post: string;
  }
}

class UploadOrigin extends S.Opaque<UploadOrigin, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("upload") }).pipe(
    $I.annoteSchema("UploadOrigin", { description: "Bytes the operator handed in, such as a reference image." })
  )
) {}

declare namespace UploadOrigin {
  export interface Encoded {
    readonly kind: "upload";
  }
}

/**
 * **Example** (Say the bytes are for the second slot of a post)
 *
 * ```ts import.meta.vitest name="Say the bytes are for the second slot of a post"
 * import { AssetOrigin } from "@/core/asset"
 * import { PostId } from "@/core/post"
 *
 * const origin = AssetOrigin.cases.slot.make({ post: PostId.make("post:1"), ordinal: 1 })
 * AssetOrigin.guards.upload(origin) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AssetOrigin = OriginKind.mapMembers(() => Tuple.make(SlotOrigin, UploadOrigin)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("AssetOrigin", { description: "What a file is being stored for, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type AssetOrigin = typeof AssetOrigin.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AssetOrigin {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = SlotOrigin.Encoded | UploadOrigin.Encoded;
}

/**
 * **Example** (Tell a fresh file from one already held)
 *
 * ```ts import.meta.vitest name="Tell a fresh file from one already held"
 * import { Dimensions, ImageAsset, Ingested } from "@/core/asset"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as ByteSize from "effect/ByteSize"
 * import * as DateTime from "effect/DateTime"
 *
 * const asset = ImageAsset.make({
 *   id: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   bytes: ByteSize.bytes(100),
 *   mediaType: "image/jpeg",
 *   dimensions: Dimensions.make({ width: 10, height: 10 }),
 *   savedAt: DateTime.makeUnsafe(0),
 * })
 * Ingested.make({ asset, alreadyHeld: true }).alreadyHeld // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Ingested extends S.Opaque<Ingested, { readonly brand: unique symbol }>()(
  S.Struct({
    asset: Asset,
    alreadyHeld: S.Boolean.pipe(
      S.annotateKey({ description: "Whether a file with the same SHA-256 was held before these bytes arrived." })
    ),
  }).pipe($I.annoteSchema("Ingested", { description: "The asset some bytes are, and whether it was new." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Ingested {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly alreadyHeld: boolean;
    readonly asset: Asset.Encoded;
  }
}

/**
 * **Example** (Report an asset that is not held)
 *
 * ```ts import.meta.vitest name="Report an asset that is not held"
 * import { AssetNotFound } from "@/core/asset"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * AssetNotFound.make({ asset })._tag // => "AssetNotFound"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AssetNotFound extends S.TaggedError<AssetNotFound, { readonly brand: unique symbol }>($I`AssetNotFound`)(
  "AssetNotFound",
  { asset: Sha256.Sha256Hex },
  $I.annoteError<AssetNotFound>("AssetNotFound", { description: "No file with this SHA-256 is held." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AssetNotFound {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "AssetNotFound";
    readonly asset: string;
  }
}

/**
 * **Example** (Refuse bytes that are no picture or video)
 *
 * ```ts import.meta.vitest name="Refuse bytes that are no picture or video"
 * import { UnsupportedMedia } from "@/core/asset"
 *
 * UnsupportedMedia.make({ detail: "application/pdf" }).detail // => "application/pdf"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class UnsupportedMedia extends S.TaggedError<UnsupportedMedia, { readonly brand: unique symbol }>(
  $I`UnsupportedMedia`
)(
  "UnsupportedMedia",
  { detail: S.String },
  $I.annoteError<UnsupportedMedia>("UnsupportedMedia", {
    description: "The bytes are not an image or video the lab keeps.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace UnsupportedMedia {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "UnsupportedMedia";
    readonly detail: string;
  }
}

/**
 * **Example** (Report a party view that could not be rebuilt)
 *
 * ```ts import.meta.vitest name="Report a party view that could not be rebuilt"
 * import { ViewFailed } from "@/core/asset"
 *
 * ViewFailed.make({ detail: "cross-device link" }).detail // => "cross-device link"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ViewFailed extends S.TaggedError<ViewFailed, { readonly brand: unique symbol }>($I`ViewFailed`)(
  "ViewFailed",
  { detail: S.String },
  $I.annoteError<ViewFailed>("ViewFailed", {
    description: "The browsable tree of hard links under parties/ could not be rebuilt.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ViewFailed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "ViewFailed";
    readonly detail: string;
  }
}

/**
 * **Details**
 *
 * `path` is where the store keeps the bytes, under their SHA-256; it is for
 * reading the file, never for naming it to the operator.
 *
 * **Example** (Name the file behind an asset)
 *
 * ```ts import.meta.vitest name="Name the file behind an asset"
 * import { Dimensions, HeldFile, ImageAsset } from "@/core/asset"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as ByteSize from "effect/ByteSize"
 * import * as DateTime from "effect/DateTime"
 *
 * const id = Sha256.Sha256Hex.make("a".repeat(64))
 * const held = HeldFile.make({
 *   asset: ImageAsset.make({
 *     id,
 *     bytes: ByteSize.bytes(10),
 *     savedAt: DateTime.makeUnsafe(0),
 *     mediaType: "image/jpeg",
 *     dimensions: Dimensions.make({ width: 4, height: 3 }),
 *   }),
 *   path: `/library/assets/aa/${id}.jpg`,
 * })
 * held.asset.kind // => "image"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HeldFile extends S.Opaque<HeldFile, { readonly brand: unique symbol }>()(
  S.Struct({
    asset: Asset,
    path: S.NonEmptyString.pipe(S.annotateKey({ description: "Absolute path of the stored bytes." })),
  }).pipe($I.annoteSchema("HeldFile", { description: "An asset and the file its bytes are kept in." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace HeldFile {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly asset: Asset.Encoded;
    readonly path: string;
  }
}

/**
 * **Details**
 *
 * `ingest` stores bytes once under their SHA-256 and, for a slot, points the
 * slot at the asset; bytes already held return the held asset. `nearGroups`
 * groups by perceptual hash the pictures of every post a party's confirmed
 * accounts published, co-authored, are tagged in or were found on, with its
 * references and the pictures judged to show it. `describe` reads what is
 * held about one asset.
 * `rebuildView` rewrites `parties/<party>/<platform>/<handle>/` from the
 * database; the tree is never read back. `locate` finds the file of a held
 * asset, for serving its bytes.
 *
 * **Example** (Store an uploaded reference image)
 *
 * ```ts import.meta.vitest name="Store an uploaded reference image"
 * import { AssetOrigin, Assets } from "@/core/asset"
 * import * as Effect from "effect/Effect"
 *
 * const stored = Effect.gen(function* () {
 *   const assets = yield* Assets
 *   return yield* assets.ingest(new Uint8Array([0xff, 0xd8, 0xff]), AssetOrigin.cases.upload.make({}))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Assets extends Context.Service<
  Assets,
  {
    readonly ingest: (
      bytes: Uint8Array,
      origin: AssetOrigin
    ) => Effect.Effect<Ingested, UnsupportedMedia | SlotNotFound | StorageFailed>;
    readonly nearGroups: (party: PartyId) => Effect.Effect<ReadonlyArray<NearGroup>, PartyNotFound | StorageFailed>;
    readonly rebuildView: Effect.Effect<void, ViewFailed | StorageFailed>;
    readonly locate: (asset: Sha256.Sha256Hex) => Effect.Effect<HeldFile, AssetNotFound | StorageFailed>;
    readonly describe: (asset: Sha256.Sha256Hex) => Effect.Effect<Asset, AssetNotFound | StorageFailed>;
  }
>()($I`Assets`) {}
