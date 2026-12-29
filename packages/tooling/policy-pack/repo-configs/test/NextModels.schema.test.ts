import {
  FileSizeSuffix,
  ImageConfig,
  ImageConfigComplete,
  LoggingConfig,
  SassOptions,
  SizeLimit,
} from "@beep/repo-configs/next";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const decodeUnknownImageConfigComplete = S.decodeUnknownEffect(ImageConfigComplete);
const decodeLoggingConfig = S.decodeUnknownEffect(LoggingConfig);
const decodeSassOptions = S.decodeUnknownEffect(SassOptions);

const expectRoundTrip = <Schema extends S.Top & S.ConstraintEncoder<unknown> & S.ConstraintDecoder<unknown>>(
  schema: Schema,
  value: Schema["Type"]
) => {
  const encoded = Result.getOrThrow(S.encodeResult(schema)(value));
  const decoded = Result.getOrThrow(S.decodeUnknownResult(schema)(encoded));

  assertTrue(Equal.equals(decoded, value));
};

describe("Next shared schemas", () => {
  it("accepts Next.js file size suffixes and size limits", () => {
    expect(Result.getOrThrow(S.decodeResult(FileSizeSuffix)("kb"))).toBe("kb");
    expect(Result.getOrThrow(S.decodeResult(FileSizeSuffix)("MB"))).toBe("MB");
    expect(Result.getOrThrow(S.decodeResult(SizeLimit)(1024))).toBe(1024);
    expect(Result.getOrThrow(S.decodeResult(SizeLimit)("1.5gb"))).toBe("1.5gb");
  });

  it("rejects malformed size suffixes and size limit strings", () => {
    assertNone(S.decodeUnknownOption(FileSizeSuffix)("xb"));
    assertNone(S.decodeUnknownOption(FileSizeSuffix)("mbps"));
    assertNone(S.decodeOption(SizeLimit)(-1));
    assertNone(S.decodeOption(SizeLimit)("-2KB"));
    assertNone(S.decodeUnknownOption(SizeLimit)("1"));
    assertNone(S.decodeUnknownOption(SizeLimit)("1xb"));
    assertNone(S.decodeUnknownOption(SizeLimit)("mb"));
  });

  it.prop(
    "FileSizeSuffix: round-trips schema-derived primitive values",
    [Arbitrary.schema(FileSizeSuffix)],
    ([value]) => {
      expectRoundTrip(FileSizeSuffix, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it.prop(
    "SizeLimit: round-trips schema-derived primitive values",
    [Arbitrary.schema(SizeLimit)],
    ([value]) => {
      expectRoundTrip(SizeLimit, value);
    },
    { arbitrary: fcRuns(25) }
  );
});

describe("Next image schemas", () => {
  it.prop(
    "ImageConfigComplete: round-trips schema-derived complete image configs",
    [Arbitrary.schema(ImageConfigComplete)],
    ([value]) => {
      expectRoundTrip(ImageConfigComplete, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it.prop(
    "ImageConfig: round-trips schema-derived partial image configs",
    [Arbitrary.schema(ImageConfig)],
    ([value]) => {
      expectRoundTrip(ImageConfig, value);
    },
    { arbitrary: fcRuns(25) }
  );

  it.effect("rejects out-of-domain image quality values", () =>
    Effect.gen(function* () {
      (yield* Effect.exit(
        decodeUnknownImageConfigComplete({
          deviceSizes: [640],
          imageSizes: [32],
          loader: "default",
          path: "/_next/image",
          loaderFile: "",
          disableStaticImages: false,
          minimumCacheTTL: 0,
          formats: ["image/webp"],
          maximumDiskCacheSize: undefined,
          maximumRedirects: 0,
          maximumResponseBody: 0,
          dangerouslyAllowLocalIP: false,
          dangerouslyAllowSVG: false,
          contentSecurityPolicy: "",
          contentDispositionType: "attachment",
          localPatterns: undefined,
          remotePatterns: [],
          qualities: [101],
          unoptimized: false,
          customCacheHandler: false,
        })
      )).pipe(Exit.isFailure, assertTrue);
    })
  );
});

describe("Next config primitive schemas", () => {
  it.effect("accepts logging config with empty incoming request options", () =>
    Effect.gen(function* () {
      const decodedLoggingConfig = yield* decodeLoggingConfig({ incomingRequests: {} });
      expect(decodedLoggingConfig).toEqual({
        incomingRequests: {},
      });
    })
  );
});

describe("Next compiler schemas", () => {
  it.effect("accepts Sass options with implementation and package-specific passthrough keys", () =>
    Effect.gen(function* () {
      const options = {
        implementation: "sass",
        silenceDeprecations: ["legacy-js-api"],
      };
      const decodedSassOptions = yield* decodeSassOptions(options);
      expect(decodedSassOptions).toEqual(options);
    })
  );

  it.effect("rejects non-object Sass options and non-string implementations", () =>
    Effect.gen(function* () {
      (yield* Effect.exit(decodeSassOptions(["sass"]))).pipe(Exit.isFailure, assertTrue);
      (yield* Effect.exit(decodeSassOptions({ implementation: false }))).pipe(Exit.isFailure, assertTrue);
    })
  );
});
