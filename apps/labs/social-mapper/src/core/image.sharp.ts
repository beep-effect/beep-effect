/**
 * The picture port backed by sharp.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import sharp from "sharp";
import { Dimensions, UnsupportedMedia } from "./asset.ts";
import { Decoded, Images } from "./image.ts";

const pixelLimit = 268_402_689;

const unsupported = (cause: unknown) => UnsupportedMedia.make({ detail: `${cause}` });

const decode = Effect.fn("Images.decode")(function* (bytes: Uint8Array) {
  const upright = yield* Effect.tryPromise({
    try: () =>
      sharp(bytes, { failOn: "error", limitInputPixels: pixelLimit })
        .rotate()
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .toColorspace("srgb")
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
    catch: unsupported,
  });
  const { width, height, channels } = upright.info;
  const grid = yield* Effect.tryPromise({
    try: () =>
      sharp(upright.data, { raw: { width, height, channels } })
        .resize(13, 12, { fit: "fill" })
        .greyscale()
        .raw()
        .toBuffer(),
    catch: unsupported,
  });
  return Decoded.make({ dimensions: Dimensions.make({ width, height }), gray: new Uint8Array(grid) });
});

/**
 * **Details**
 *
 * Applies the picture's orientation, flattens transparency onto white and
 * resizes to the 13 by 12 grid exactly as the CLI's image curation does, so
 * hashes from both agree.
 *
 * **Example** (Provide the sharp picture port)
 *
 * ```ts import.meta.vitest name="Provide the sharp picture port"
 * import { ImagesSharp } from "@/core/image.sharp"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(ImagesSharp) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const ImagesSharp: Layer.Layer<Images> = Layer.succeed(Images, { decode });
