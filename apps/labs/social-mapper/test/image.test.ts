import { describe, it } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import sharp from "sharp";
import { Dimensions, PerceptualHash } from "@/core/asset";
import { Images, perceptualHashFromGray } from "@/core/image";
import { ImagesSharp } from "@/core/image.sharp";

const grid = (pixel: (x: number, y: number) => number) =>
  Uint8Array.from({ length: 13 * 12 }, (_, index) => pixel(index % 13, Math.floor(index / 13)));

describe("perceptualHashFromGray", () => {
  it("sets no bit for a flat picture and every bit for one that darkens left to right", () => {
    strictEqual(perceptualHashFromGray(grid(() => 128)), Str.repeat(36)("0"));
    strictEqual(perceptualHashFromGray(grid((x) => 250 - x * 10)), Str.repeat(36)("f"));
  });

  it("writes the bits row by row, most significant first", () => {
    const firstPairOnly = grid((x, y) => (x === 0 && y === 0 ? 255 : 0));
    strictEqual(perceptualHashFromGray(firstPairOnly), `8${Str.repeat(35)("0")}`);
  });

  it("reads a short grid as dark past its end", () => {
    strictEqual(
      PerceptualHash.distance(
        perceptualHashFromGray(new Uint8Array([9])),
        PerceptualHash.make(`8${Str.repeat(35)("0")}`)
      ),
      0
    );
  });
});

describe("ImagesSharp", () => {
  it.layer(ImagesSharp, { timeout: "10 seconds" })((it) => {
    it.effect("reads the upright size of a picture and its 13 by 12 grey grid", () =>
      Effect.gen(function* () {
        const images = yield* Images;
        const bytes = yield* Effect.promise(() =>
          sharp({ create: { width: 40, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
            .png()
            .toBuffer()
        );
        const decoded = yield* images.decode(new Uint8Array(bytes));
        deepStrictEqual(decoded.dimensions, Dimensions.make({ width: 40, height: 30 }));
        strictEqual(decoded.gray.length, 13 * 12);
        strictEqual(perceptualHashFromGray(decoded.gray), Str.repeat(36)("0"));
      })
    );

    it.effect("refuses bytes that are not a picture", () =>
      Effect.gen(function* () {
        const images = yield* Images;
        const error = yield* Effect.flip(images.decode(new Uint8Array([1, 2, 3])));
        strictEqual(error._tag, "UnsupportedMedia");
      })
    );
  });
});
