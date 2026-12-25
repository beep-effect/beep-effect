import { fcRuns } from "@beep/fc-runs";
import * as Color from "@beep/schema/Color";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const decodeColorDarken = S.decodeUnknownEffect(Color.Darken);
const decodeColorGenerateAlphaScale = S.decodeUnknownEffect(Color.GenerateAlphaScale);
const decodeColorGenerateNeutralScale = S.decodeUnknownEffect(Color.GenerateNeutralScale);
const decodeColorGenerateScale = S.decodeUnknownEffect(Color.GenerateScale);
const decodeColorHexToRgb = S.decodeUnknownEffect(Color.HexToRgb);
const decodeColorLighten = S.decodeUnknownEffect(Color.Lighten);
const decodeColorMixColors = S.decodeUnknownEffect(Color.MixColors);
const decodeColorNormalizeHexColor = S.decodeUnknownEffect(Color.NormalizeHexColor);
const decodeColorOklchToHex = S.decodeUnknownEffect(Color.OklchToHex);
const decodeColorOklchToRgb = S.decodeUnknownEffect(Color.OklchToRgb);
const decodeColorRgbToHex = S.decodeUnknownEffect(Color.RgbToHex);
const decodeColorRgbToOklch = S.decodeUnknownEffect(Color.RgbToOklch);
const decodeColorWithAlpha = S.decodeUnknownEffect(Color.WithAlpha);
const decodeUnknownColorColorAmount = S.decodeUnknownEffect(Color.ColorAmount);
const decodeUnknownColorHexToRgb = S.decodeUnknownEffect(Color.HexToRgb);
const decodeUnknownColorRgbToHex = S.decodeUnknownEffect(Color.RgbToHex);
const encodeColorColorAmount = S.encodeEffect(Color.ColorAmount);
const encodeColorDarken = S.encodeEffect(Color.Darken);
const encodeColorGenerateAlphaScale = S.encodeEffect(Color.GenerateAlphaScale);
const encodeColorGenerateNeutralScale = S.encodeEffect(Color.GenerateNeutralScale);
const encodeColorGenerateScale = S.encodeEffect(Color.GenerateScale);
const encodeColorLighten = S.encodeEffect(Color.Lighten);
const encodeColorMixColors = S.encodeEffect(Color.MixColors);
const encodeColorOklchToHex = S.encodeEffect(Color.OklchToHex);
const encodeColorOklchToRgb = S.encodeEffect(Color.OklchToRgb);
const encodeColorRgbToHex = S.encodeEffect(Color.RgbToHex);
const encodeColorRgbToOklch = S.encodeEffect(Color.RgbToOklch);
const encodeColorWithAlpha = S.encodeEffect(Color.WithAlpha);

describe("Color", () => {
  it.effect(
    "normalizes shorthand and canonical hex inputs",
    Effect.fnUntraced(function* () {
      const decodedColorNormalizeHexColor = yield* decodeColorNormalizeHexColor("#abc");
      expect(decodedColorNormalizeHexColor).toBe("#aabbcc");
      const decodedColorNormalizeHexColor1 = yield* decodeColorNormalizeHexColor("#AABBCC");
      expect(decodedColorNormalizeHexColor1).toBe("#aabbcc");
    })
  );

  it.effect(
    "round-trips RGB and OKLCH conversion branches",
    Effect.fnUntraced(function* () {
      const black = yield* decodeColorHexToRgb("#000");
      const white = yield* decodeColorHexToRgb("#fff");

      expect(black).toMatchObject({ r: 0, g: 0, b: 0 });
      expect(white).toMatchObject({ r: 1, g: 1, b: 1 });
      const decodedColorRgbToHex = yield* decodeColorRgbToHex({ r: -1, g: 0.5, b: 2 });
      expect(decodedColorRgbToHex).toBe("#0080ff");

      const blueOklch = yield* decodeColorRgbToOklch({ r: 0, g: 0, b: 1 });
      const redOklch = yield* decodeColorRgbToOklch({ r: 1, g: 0, b: 0 });

      expect(blueOklch.h).toBeGreaterThan(0);
      expect(redOklch.h).toBeGreaterThan(0);
      const decodedColorOklchToHex = yield* decodeColorOklchToHex(blueOklch);
      expect(decodedColorOklchToHex).toBe("#0000ff");
      expect((yield* decodeColorOklchToRgb({ l: 0.001, c: 0, h: 0 })).r).toBeGreaterThanOrEqual(0);
    })
  );

  it.effect(
    "generates scales and color helper outputs for both light and dark modes",
    Effect.fnUntraced(function* () {
      const darkScale = yield* decodeColorGenerateScale({ seed: "#3b82f6", isDark: true });
      const lightScale = yield* decodeColorGenerateScale({ seed: "#3b82f6", isDark: false });
      const darkNeutral = yield* decodeColorGenerateNeutralScale({ seed: "#3b82f6", isDark: true });
      const lightNeutral = yield* decodeColorGenerateNeutralScale({ seed: "#3b82f6", isDark: false });
      const darkAlpha = yield* decodeColorGenerateAlphaScale({ scale: darkScale, isDark: true });
      const lightAlpha = yield* decodeColorGenerateAlphaScale({ scale: lightScale, isDark: false });

      expect(darkScale).toHaveLength(12);
      expect(lightScale).toHaveLength(12);
      expect(darkNeutral).toHaveLength(12);
      expect(lightNeutral).toHaveLength(12);
      expect(darkAlpha).toHaveLength(12);
      expect(lightAlpha).toHaveLength(12);
      const decodedColorMixColors = yield* decodeColorMixColors({ color1: "#000", color2: "#fff", amount: 0.5 });
      expect(decodedColorMixColors).toMatch(/^#[0-9a-f]{6}$/);
      const decodedColorLighten = yield* decodeColorLighten({ color: "#000", amount: 1 });
      expect(decodedColorLighten).toBe("#ffffff");
      const decodedColorDarken = yield* decodeColorDarken({ color: "#fff", amount: 1 });
      expect(decodedColorDarken).toBe("#000000");
      const decodedColorWithAlpha = yield* decodeColorWithAlpha({ color: "#336699", alpha: 0.25 });
      expect(decodedColorWithAlpha).toBe("rgba(51, 102, 153, 0.25)");
    })
  );

  it.effect(
    "refuses to encode one-way conversion and adjustment results",
    Effect.fnUntraced(function* () {
      const forbiddenMessage = <A>(effect: Effect.Effect<A, S.SchemaError>) =>
        Effect.match(effect, { onFailure: (error) => error.message, onSuccess: () => "encoded" });
      const hex = yield* decodeColorRgbToHex({ r: 0, g: 0, b: 1 });
      const oklch = yield* decodeColorRgbToOklch({ r: 0, g: 0, b: 1 });
      const rgb = yield* decodeColorOklchToRgb({ l: 0.5, c: 0.1, h: 120 });
      const oklchHex = yield* decodeColorOklchToHex(oklch);
      const mixed = yield* decodeColorMixColors({ color1: "#000", color2: "#fff", amount: 0.5 });
      const lighter = yield* decodeColorLighten({ color: "#000", amount: 1 });
      const darker = yield* decodeColorDarken({ color: "#fff", amount: 1 });
      const translucent = yield* decodeColorWithAlpha({ color: "#336699", alpha: 0.25 });

      const forbiddenMessage2 = yield* forbiddenMessage(encodeColorRgbToHex(hex));
      expect(forbiddenMessage2).toContain("Encoding RgbToHex results back to RGB");
      const forbiddenMessage3 = yield* forbiddenMessage(encodeColorRgbToOklch(oklch));
      expect(forbiddenMessage3).toContain("Encoding RgbToOklch results back to RGB");
      const forbiddenMessage4 = yield* forbiddenMessage(encodeColorOklchToRgb(rgb));
      expect(forbiddenMessage4).toContain("Encoding OklchToRgb results back to OKLCH");
      const forbiddenMessage5 = yield* forbiddenMessage(encodeColorOklchToHex(oklchHex));
      expect(forbiddenMessage5).toContain("Encoding OklchToHex results back to OKLCH");
      const forbiddenMessage6 = yield* forbiddenMessage(encodeColorMixColors(mixed));
      expect(forbiddenMessage6).toContain("Encoding MixColors results back");
      const forbiddenMessage7 = yield* forbiddenMessage(encodeColorLighten(lighter));
      expect(forbiddenMessage7).toContain("Encoding Lighten results back");
      const forbiddenMessage8 = yield* forbiddenMessage(encodeColorDarken(darker));
      expect(forbiddenMessage8).toContain("Encoding Darken results back");
      const forbiddenMessage9 = yield* forbiddenMessage(encodeColorWithAlpha(translucent));
      expect(forbiddenMessage9).toContain("Encoding WithAlpha results back");
    })
  );

  it.effect(
    "refuses to encode generated scales back to their requests",
    Effect.fnUntraced(function* () {
      const scale = yield* decodeColorGenerateScale({ seed: "#3b82f6", isDark: false });
      const neutral = yield* decodeColorGenerateNeutralScale({ seed: "#3b82f6", isDark: false });
      const alpha = yield* decodeColorGenerateAlphaScale({ scale, isDark: false });

      const scaleError = yield* Effect.flip(encodeColorGenerateScale(scale));
      expect(scaleError.message).toContain("Encoding GenerateScale results back");
      const neutralError = yield* Effect.flip(encodeColorGenerateNeutralScale(neutral));
      expect(neutralError.message).toContain("Encoding GenerateNeutralScale results back");
      const alphaError = yield* Effect.flip(encodeColorGenerateAlphaScale(alpha));
      expect(alphaError.message).toContain("Encoding GenerateAlphaScale results back");
    })
  );

  it.effect.prop(
    "canonical hex colors round-trip losslessly through RGB",
    [Arbitrary.schema(Color.HexColor)],
    Effect.fnUntraced(function* ([hex]) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      const rgb = yield* decodeUnknownColorHexToRgb(hex);
      const decodedUnknownColorRgbToHex = yield* decodeUnknownColorRgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b });
      expect(decodedUnknownColorRgbToHex).toBe(hex);

      return true;
    }),
    { arbitrary: fcRuns(50) }
  );

  it.effect.prop(
    "derives only bounded color amounts from the source schema",
    [Arbitrary.schema(Color.ColorAmount)],
    Effect.fnUntraced(function* ([amount]) {
      expect(amount).toBeGreaterThanOrEqual(0);
      expect(amount).toBeLessThanOrEqual(1);
      const encodedColorColorAmount = yield* encodeColorColorAmount(amount);
      const decodedUnknownColorColorAmount = yield* decodeUnknownColorColorAmount(encodedColorColorAmount);
      expect(decodedUnknownColorColorAmount).toBe(amount);

      return true;
    }),
    { arbitrary: fcRuns(25) }
  );
});
