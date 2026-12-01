/**
 * The port the asset store reads pictures through: pixel size and a small
 * greyscale grid, from which the perceptual hash is computed here.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Dimensions, PerceptualHash } from "./asset.ts";
import type * as Effect from "effect/Effect";
import type { UnsupportedMedia } from "./asset.ts";

const $I = $SocialMapperId.create("core/image");

const gridWidth = 13;

const gridHeight = 12;

const byteAt = (bytes: ReadonlyArray<number>, index: number): number => O.getOrElse(A.get(bytes, index), () => 0);

const nibble = (bits: ReadonlyArray<boolean>): string =>
  A.reduce(bits, 0, (value, bit) => value * 2 + (bit ? 1 : 0)).toString(16);

/**
 * **Details**
 *
 * `gray` is the picture resized to 13 by 12 pixels, one greyscale byte per
 * pixel, row by row; `dimensions` is the size of the picture after its
 * orientation is applied.
 *
 * **Example** (Describe a decoded picture)
 *
 * ```ts import.meta.vitest name="Describe a decoded picture"
 * import { Dimensions } from "@/core/asset"
 * import { Decoded } from "@/core/image"
 *
 * const decoded = Decoded.make({
 *   dimensions: Dimensions.make({ width: 1080, height: 1350 }),
 *   gray: new Uint8Array(13 * 12),
 * })
 * decoded.dimensions.width // => 1080
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Decoded extends S.Opaque<Decoded, { readonly brand: unique symbol }>()(
  S.Struct({
    dimensions: Dimensions,
    gray: S.Uint8Array.pipe(S.annotateKey({ description: "The picture as a 13 by 12 greyscale grid, row by row." })),
  }).pipe($I.annoteSchema("Decoded", { description: "What the asset store needs from a decoded picture." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Decoded {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly dimensions: { readonly height: number; readonly width: number };
    readonly gray: Uint8Array;
  }
}

/**
 * The 144-bit difference hash of a 13 by 12 greyscale grid: one bit per
 * pair of horizontally neighbouring pixels, set when the left one is
 * brighter, written as hexadecimal four bits at a time.
 *
 * **Details**
 *
 * Ported from the CLI's image curation so that hashes the lab computes match
 * the ones the CLI writes.
 *
 * **Example** (Hash a flat grey picture)
 *
 * ```ts import.meta.vitest name="Hash a flat grey picture"
 * import { perceptualHashFromGray } from "@/core/image"
 *
 * perceptualHashFromGray(new Uint8Array(13 * 12).fill(128)) // => "000000000000000000000000000000000000"
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const perceptualHashFromGray = (gray: Uint8Array): PerceptualHash => {
  const bytes = A.fromIterable(gray);
  return pipe(
    A.flatMap(A.makeBy(gridHeight, Number), (y) =>
      A.map(
        A.makeBy(gridHeight, Number),
        (x) => byteAt(bytes, y * gridWidth + x) > byteAt(bytes, y * gridWidth + x + 1)
      )
    ),
    A.chunksOf(4),
    A.map(nibble),
    A.join(""),
    PerceptualHash.make
  );
};

/**
 * **Details**
 *
 * `decode` fails with `UnsupportedMedia` for bytes that are not a picture it
 * can read. The store calls it for images only; videos keep no pixel size.
 *
 * **Example** (Read a picture through the port)
 *
 * ```ts import.meta.vitest name="Read a picture through the port"
 * import { Images } from "@/core/image"
 * import * as Effect from "effect/Effect"
 *
 * const decoded = Effect.gen(function* () {
 *   const images = yield* Images
 *   return yield* images.decode(new Uint8Array([0xff, 0xd8, 0xff]))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Images extends Context.Service<
  Images,
  { readonly decode: (bytes: Uint8Array) => Effect.Effect<Decoded, UnsupportedMedia> }
>()($I`Images`) {}
