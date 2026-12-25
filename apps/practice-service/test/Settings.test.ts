/**
 * The switches of `serve` and the setting two loops share.
 */
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { PracticeServiceSwitchesFromEnv, ReviewHubDataDirectoryFromEnv } from "@/Settings";

const from = (env: Readonly<Record<string, string>>) => ConfigProvider.fromUnknown(env);

describe("@beep/practice-service settings", () => {
  it.effect(
    "leaves docket intake and the notice off, and serves the review hub, when nothing is set",
    Effect.fnUntraced(function* () {
      const switches = yield* PracticeServiceSwitchesFromEnv.parse(from({}));

      expect(switches).toStrictEqual({ docketIntake: false, notice: false, reviewHub: true });
    })
  );

  it.effect(
    "takes each switch from its own variable",
    Effect.fnUntraced(function* () {
      const switches = yield* PracticeServiceSwitchesFromEnv.parse(
        from({
          PRACTICE_SERVICE_DOCKET_INTAKE: "true",
          PRACTICE_SERVICE_NOTICE: "true",
          PRACTICE_SERVICE_REVIEW_HUB: "false",
        })
      );

      expect(switches).toStrictEqual({ docketIntake: true, notice: true, reviewHub: false });
    })
  );

  it.effect(
    "rejects a switch that is not a boolean instead of taking its default",
    Effect.fnUntraced(function* () {
      const results = yield* Effect.forEach(
        ["PRACTICE_SERVICE_DOCKET_INTAKE", "PRACTICE_SERVICE_NOTICE", "PRACTICE_SERVICE_REVIEW_HUB"],
        (name) => Effect.result(PracticeServiceSwitchesFromEnv.parse(from({ [name]: "maybe" }))),
        { concurrency: 1 }
      );

      expect(A.map(results, ({ _tag }) => _tag)).toStrictEqual(["Failure", "Failure", "Failure"]);
    })
  );

  it.effect(
    "requires a review hub data directory that is not empty",
    Effect.fnUntraced(function* () {
      const directory = yield* ReviewHubDataDirectoryFromEnv.parse(
        from({ PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic/review-hub" })
      );
      const missing = yield* Effect.flip(ReviewHubDataDirectoryFromEnv.parse(from({})));
      const empty = yield* Effect.flip(ReviewHubDataDirectoryFromEnv.parse(from({ PRACTICE_REVIEW_HUB_DATA_DIR: "" })));

      expect(directory).toBe("/synthetic/review-hub");
      expect([missing._tag, empty._tag]).toStrictEqual(["ConfigError", "ConfigError"]);
    })
  );
});
