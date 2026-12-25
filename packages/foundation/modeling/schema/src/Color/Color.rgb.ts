/**
 * RGB color schemas.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema";
import { $I } from "./Color.shared.ts";

const RgbChannelRangeCheck = S.isBetween(
  {
    minimum: 0,
    maximum: 1,
  },
  $I.annote("RgbChannelRangeCheck", {
    title: "RGB Channel Range",
    description: "An RGB color channel normalized to the range 0 through 1.",
    message: "RGB channels must be between 0 and 1",
  })
);

/**
 * Branded finite RGB input channel.
 *
 * **Example** (Decode finite channel value)
 *
 * ```ts
 * import { RgbInputChannel } from "@beep/schema/Color"
 * import * as S from "effect/Schema"
 *
 * const channel = S.decodeUnknownSync(RgbInputChannel)(1.25)
 * console.log(channel)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const RgbInputChannel = S.Finite.pipe(
  S.brand("RgbInputChannel"),
  $I.annoteSchema("RgbInputChannel", {
    description: "A finite RGB channel value before clamping or normalization.",
  })
);

/**
 * Type for {@link RgbInputChannel}.
 *
 * **Example** (Type decoded channel value)
 *
 * ```ts
 * import { RgbInputChannel } from "@beep/schema/Color"
 * import * as S from "effect/Schema"
 *
 * const value: RgbInputChannel = S.decodeUnknownSync(RgbInputChannel)(1.25)
 * console.log(value)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type RgbInputChannel = typeof RgbInputChannel.Type;

const RgbChannel = RgbInputChannel.pipe(
  S.check(RgbChannelRangeCheck),
  S.brand("RgbChannel"),
  $I.annoteSchema("RgbChannel", {
    description: "A normalized RGB channel value in the range 0 through 1.",
  })
);

/**
 * RGB object with finite channel inputs.
 *
 * **Example** (Decode RGB input object)
 *
 * ```ts
 * import { RgbInput } from "@beep/schema/Color"
 * import * as S from "effect/Schema"
 *
 * const color = S.decodeUnknownSync(RgbInput)({ r: 1.2, g: 0.5, b: -0.1 })
 * console.log(color.r)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export class RgbInput extends S.Opaque<RgbInput, { readonly brand: unique symbol }>()(
  S.Struct({
    r: RgbInputChannel.annotateKey({ description: "Red input channel." }),
    g: RgbInputChannel.annotateKey({ description: "Green input channel." }),
    b: RgbInputChannel.annotateKey({ description: "Blue input channel." }),
  }).pipe(
    $I.annoteSchema("RgbInput", {
      description: "An RGB color object with finite input channels.",
    })
  )
) {}

/**
 * RGB object with normalized channels.
 *
 * **Example** (Decode normalized RGB object)
 *
 * ```ts
 * import { Rgb } from "@beep/schema/Color"
 * import * as S from "effect/Schema"
 *
 * const color = S.decodeUnknownSync(Rgb)({ r: 0.23, g: 0.51, b: 0.96 })
 * console.log(color.g)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export class Rgb extends S.Opaque<Rgb, { readonly brand: unique symbol }>()(
  S.Struct({
    r: RgbChannel.annotateKey({ description: "Normalized red channel." }),
    g: RgbChannel.annotateKey({ description: "Normalized green channel." }),
    b: RgbChannel.annotateKey({ description: "Normalized blue channel." }),
  }).pipe(
    $I.annoteSchema("Rgb", {
      description: "A normalized RGB color object.",
    })
  )
) {}
