import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Inspectable from "effect/Inspectable";
import * as Redacted from "effect/Redacted";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ReviewHubConfig, ReviewHubConfigFromEnv } from "@/hub/Config";

const environment = {
  PORT: "8787",
  PRACTICE_REVIEW_HUB_ALLOWED_LOGINS: "attorney@example.test",
  PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic-review-hub",
};

const token = "synthetic-test-token-with-32-characters";

const encodeConfig = ReviewHubConfig.pipe(S.toCodecJson, S.fromJsonString, S.encodeEffect);

describe("review hub credential configuration", () => {
  it.effect("fails closed when the independent application credential is absent", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(ReviewHubConfigFromEnv).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment))
      );
      expect(Inspectable.toStringUnknown(error)).toContain("PRACTICE_REVIEW_HUB_API_TOKEN");
    })
  );

  for (const invalid of ["", "short-synthetic-token", Str.repeat(257)("x")]) {
    it.effect(`rejects a credential of length ${Str.length(invalid)}`, () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(ReviewHubConfigFromEnv).pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({ ...environment, PRACTICE_REVIEW_HUB_API_TOKEN: invalid })
          )
        );
        if (Str.isNonEmpty(invalid)) expect(Inspectable.toStringUnknown(error)).not.toContain(invalid);
      })
    );
  }

  it.effect("retains the credential as Redacted and prevents config JSON from exposing it", () =>
    Effect.gen(function* () {
      const config = yield* ReviewHubConfigFromEnv.pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown({ ...environment, PRACTICE_REVIEW_HUB_API_TOKEN: token })
        )
      );
      expect(Redacted.value(config.apiToken)).toBe(token);
      expect(Inspectable.toStringUnknown(config)).not.toContain(token);
      const error = yield* Effect.flip(encodeConfig(config));
      expect(Inspectable.toStringUnknown(error)).not.toContain(token);
    })
  );
});
