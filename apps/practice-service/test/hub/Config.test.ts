import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";
import { ReviewHubConfigFromEnv, ReviewNoticeConfig, ReviewNoticeConfigFromEnv, reviewNoticeFlags } from "@/hub/Config";
import { Platform } from "./Hub.fixture.ts";

const CommandEnvironment = Layer.mergeAll(
  Platform,
  Stdio.layerTest({}),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("Unexpected terminal size subscription"),
      readInput: Effect.die("Unexpected terminal input"),
      readLine: Effect.die("Unexpected terminal input"),
      display: () => Effect.void,
    })
  ),
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make(() => Effect.die("Unexpected process execution"))
  )
);

const hubEnvironment = {
  PRACTICE_REVIEW_HUB_ALLOWED_LOGINS: " attorney@example.test, , paralegal@example.test ",
  PRACTICE_REVIEW_HUB_API_TOKEN: "synthetic-test-token-with-32-characters",
  PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic/review-hub",
};

const withEnvironment =
  (environment: Readonly<Record<string, string>>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment));

const noticeConfig = (claudeFolder: O.Option<string>) =>
  S.decodeEffect(ReviewNoticeConfig)({ claudeFolder, dataDirectory: "/synthetic/review-hub", timeZone: "UTC" });

const resolvedFolder = Effect.fnUntraced(function* (
  args: ReadonlyArray<string>,
  environment: Readonly<Record<string, string>>
) {
  const seen = yield* Ref.make<ReadonlyArray<string>>([]);
  const notice = Command.make("notice", reviewNoticeFlags, (flags) =>
    Effect.flatMap(S.decodeEffect(ReviewNoticeConfig)(flags), ({ claudeFolder }) =>
      Ref.update(seen, A.append(O.getOrElse(claudeFolder, () => "none")))
    )
  );
  yield* Command.runWith(notice, { version: "0.0.0" })([
    "--data-dir",
    "/synthetic/review-hub",
    "--time-zone",
    "UTC",
    ...args,
  ]).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment)));
  return yield* Ref.get(seen);
});

describe("review hub configuration", () => {
  it.effect("trims the login allow-list and preserves the configured server settings", () =>
    Effect.gen(function* () {
      const config = yield* ReviewHubConfigFromEnv.pipe(withEnvironment({ ...hubEnvironment, PORT: "8787" }));
      expect(config.allowedLogins).toEqual(["attorney@example.test", "paralegal@example.test"]);
      expect(config.dataDirectory).toBe("/synthetic/review-hub");
      expect(config.port).toBe(8787);
    })
  );

  it.effect("rejects an empty allow-list, an empty data directory, and an invalid port", () =>
    Effect.gen(function* () {
      const valid = { ...hubEnvironment, PORT: "8787" };
      for (const invalid of [
        { ...valid, PRACTICE_REVIEW_HUB_ALLOWED_LOGINS: " , " },
        { ...valid, PRACTICE_REVIEW_HUB_DATA_DIR: "" },
        { ...valid, PORT: "65536" },
      ]) {
        const result = yield* ReviewHubConfigFromEnv.pipe(withEnvironment(invalid), Effect.result);
        expect(result._tag).toBe("Failure");
      }
    })
  );

  it.effect("listens on port 8787 when PORT is not set", () =>
    Effect.gen(function* () {
      const config = yield* ReviewHubConfigFromEnv.pipe(withEnvironment(hubEnvironment));
      expect(config.port).toBe(8787);
    })
  );

  it.effect("reads the notice settings of serve, with or without a Claude Code folder", () =>
    Effect.gen(function* () {
      const plain = { PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic/review-hub", PRACTICE_REVIEW_HUB_TIME_ZONE: "UTC" };
      const withoutFolder = yield* ReviewNoticeConfigFromEnv.pipe(withEnvironment(plain));
      const withFolder = yield* ReviewNoticeConfigFromEnv.pipe(
        withEnvironment({ ...plain, PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER: "C:/Users/attorney/Review" })
      );

      expect(
        A.map([withoutFolder, withFolder], ({ claudeFolder, dataDirectory, timeZone }) => [
          O.getOrElse(claudeFolder, () => "none"),
          dataDirectory,
          DateTime.zoneToString(timeZone),
        ])
      ).toStrictEqual([
        ["none", "/synthetic/review-hub", "UTC"],
        ["C:/Users/attorney/Review", "/synthetic/review-hub", "UTC"],
      ]);
    })
  );

  it.effect("rejects notice settings without a time zone, with an unknown one, and with a relative folder", () =>
    Effect.gen(function* () {
      const valid = { PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic/review-hub", PRACTICE_REVIEW_HUB_TIME_ZONE: "UTC" };
      const results = yield* Effect.forEach(
        [
          { PRACTICE_REVIEW_HUB_DATA_DIR: "/synthetic/review-hub" },
          { ...valid, PRACTICE_REVIEW_HUB_TIME_ZONE: "Nowhere/Atlantis" },
          { ...valid, PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER: "Review" },
        ],
        (environment) => ReviewNoticeConfigFromEnv.pipe(withEnvironment(environment), Effect.result),
        { concurrency: 1 }
      );
      expect(A.map(results, ({ _tag }) => _tag)).toStrictEqual(["Failure", "Failure", "Failure"]);
    })
  );

  it.effect("accepts an absolute Windows review folder with either separator, or none", () =>
    Effect.gen(function* () {
      const folders = yield* Effect.forEach(
        [O.some("C:\\Users\\attorney\\Review"), O.some("C:/Users/attorney/Review"), O.none()],
        noticeConfig,
        { concurrency: 1 }
      );
      expect(A.map(folders, ({ claudeFolder }) => O.getOrElse(claudeFolder, () => "none"))).toStrictEqual([
        "C:\\Users\\attorney\\Review",
        "C:/Users/attorney/Review",
        "none",
      ]);
    })
  );

  it.effect("rejects a relative, drive-relative, POSIX, dot-segment or invisible-character review folder", () =>
    Effect.gen(function* () {
      const folders = [
        "Review",
        "Users\\attorney\\Review",
        "C:Review",
        "/srv/review",
        "C:/Users/attorney/../Review",
        "C:/Users/./Review",
        "C:/Users/attorney/Review\u202E",
      ];
      const results = yield* Effect.forEach(folders, (folder) => O.some(folder).pipe(noticeConfig, Effect.result), {
        concurrency: 1,
      });
      expect(A.map(results, ({ _tag }) => _tag)).toStrictEqual(A.map(folders, () => "Failure"));
    })
  );

  it.layer(CommandEnvironment, { timeout: "10 seconds" })("notice flags", (it) => {
    it.effect("reads --claude-folder, then PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER, and is none without either", () =>
      Effect.gen(function* () {
        const fromFlag = yield* resolvedFolder(["--claude-folder", "C:/Users/attorney/Review"], {});
        const fromEnvironment = yield* resolvedFolder([], {
          PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER: "C:\\Users\\attorney\\Review",
        });
        const flagFirst = yield* resolvedFolder(["--claude-folder", "C:/Users/attorney/Review"], {
          PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER: "D:/Elsewhere",
        });
        const neither = yield* resolvedFolder([], {});

        expect([fromFlag, fromEnvironment, flagFirst, neither]).toStrictEqual([
          ["C:/Users/attorney/Review"],
          ["C:\\Users\\attorney\\Review"],
          ["C:/Users/attorney/Review"],
          ["none"],
        ]);
      })
    );
  });
});
