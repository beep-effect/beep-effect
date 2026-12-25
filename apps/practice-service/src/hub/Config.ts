/**
 * Settings of the review hub and of the daily notice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import { NoticeClaudeFolder } from "@beep/law-practice-server/NoticeMailbox";
import { Port } from "@beep/schema/Port";
import { splitCommaSeparatedTrimmed } from "@beep/utils/Text";
import * as Config from "effect/Config";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { ReviewHubDataDirectoryFromEnv } from "../Settings.ts";

const $I = $PracticeServiceId.create("hub/Config");

/**
 * **Example** (Decode the settings)
 *
 * ```ts
 * import { ReviewHubConfig } from "@/hub/Config"
 * import * as S from "effect/Schema"
 * import * as Effect from "effect/Effect"
 * import * as Redacted from "effect/Redacted"
 *
 * const config = S.decodeUnknownEffect(ReviewHubConfig)({
 *   apiToken: Redacted.make("synthetic-test-token-with-32-characters"),
 *   allowedLogins: ["attorney@example.test"],
 *   dataDirectory: "/var/lib/practice-review-hub",
 *   port: 8787
 * })
 * Effect.runPromise(config).then(({ port }) => console.log(port)) // 8787
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewHubConfig extends S.Opaque<ReviewHubConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    apiToken: S.Redacted(S.String.check(S.isMinLength(32), S.isMaxLength(256)), {
      disallowJsonEncode: true,
    }).annotateKey({
      description: "Independent application credential required in addition to the proxy login header.",
    }),
    allowedLogins: S.NonEmptyArray(S.NonEmptyString).annotateKey({
      description: "Tailscale logins (the Tailscale-User-Login header) allowed to call the hub; any other gets 403.",
    }),
    dataDirectory: S.NonEmptyString.annotateKey({
      description: "Directory of the hub's verdict, answer and item files.",
    }),
    port: Port.annotateKey({
      description: "Loopback port the hub listens on; tailscale serve exposes it on the tailnet.",
    }),
  }).pipe($I.annoteSchema("ReviewHubConfig", { description: "Resolved settings of the review hub." }))
) {}

const DEFAULT_PORT = 8787;

/**
 * The hub's settings, read from the environment.
 *
 * **Details**
 *
 * `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` is a comma-separated list,
 * `PRACTICE_REVIEW_HUB_DATA_DIR` the data directory, and `PORT` the loopback
 * port, 8787 when unset. The application token comes from
 * `PRACTICE_REVIEW_HUB_API_TOKEN`.
 *
 * **Example** (Read the settings)
 *
 * ```ts
 * import * as ConfigProvider from "effect/ConfigProvider"
 * import * as Effect from "effect/Effect"
 * import { ReviewHubConfigFromEnv } from "@/hub/Config"
 *
 * const provider = ConfigProvider.fromUnknown({
 *   PRACTICE_REVIEW_HUB_ALLOWED_LOGINS: "attorney@example.test, paralegal@example.test",
 *   PRACTICE_REVIEW_HUB_API_TOKEN: "synthetic-test-token-with-32-characters",
 *   PRACTICE_REVIEW_HUB_DATA_DIR: "/var/lib/practice-review-hub"
 * })
 * Effect.runPromise(ReviewHubConfigFromEnv.pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider)))
 *   .then(({ allowedLogins }) => console.log(allowedLogins.length)) // 2
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const ReviewHubConfigFromEnv: Effect.Effect<ReviewHubConfig, Config.ConfigError | S.SchemaError> = Config.all({
  allowedLogins: Config.String("PRACTICE_REVIEW_HUB_ALLOWED_LOGINS").pipe(Config.map(splitCommaSeparatedTrimmed)),
  apiToken: Config.Redacted("PRACTICE_REVIEW_HUB_API_TOKEN"),
  dataDirectory: ReviewHubDataDirectoryFromEnv,
  port: Config.Int("PORT").pipe(Config.withDefault(DEFAULT_PORT)),
}).pipe(Effect.flatMap(S.decodeUnknownEffect(ReviewHubConfig)));

/**
 * **Details**
 *
 * `claudeFolder` is the folder on the attorney's PC that the notice's
 * "Answer them in Claude Code" link opens; with none, the notice stays plain
 * text.
 *
 * **Example** (Decode the notice settings)
 *
 * ```ts
 * import { ReviewNoticeConfig } from "@/hub/Config"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const config = S.decodeUnknownSync(ReviewNoticeConfig)({
 *   claudeFolder: O.some("C:/Users/attorney/Review"),
 *   dataDirectory: "/var/lib/practice-review-hub",
 *   timeZone: "America/Chicago"
 * })
 * console.log(O.getOrElse(config.claudeFolder, () => "none")) // "C:/Users/attorney/Review"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewNoticeConfig extends S.Opaque<ReviewNoticeConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    claudeFolder: S.Option(NoticeClaudeFolder).annotateKey({
      description: "Absolute Windows folder the notice's Claude Code link opens; none sends the plain notice.",
    }),
    dataDirectory: S.NonEmptyString.annotateKey({
      description: "Directory of the hub's item and answer files, and of the notice's last-sent day.",
    }),
    timeZone: S.TimeZoneNamedFromString.annotateKey({
      description: "IANA time zone the notice's day is counted in.",
    }),
  }).pipe($I.annoteSchema("ReviewNoticeConfig", { description: "Resolved settings of the daily notice." }))
) {}

/**
 * The notice's settings, read from the environment.
 *
 * **Details**
 *
 * They are `PRACTICE_REVIEW_HUB_DATA_DIR`, `PRACTICE_REVIEW_HUB_TIME_ZONE` and
 * the optional `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER`. The mailbox connection
 * is read separately from the other `PRACTICE_REVIEW_NOTICE_*` variables.
 *
 * **Example** (Read the settings)
 *
 * ```ts
 * import * as ConfigProvider from "effect/ConfigProvider"
 * import * as Effect from "effect/Effect"
 * import { ReviewNoticeConfigFromEnv } from "@/hub/Config"
 *
 * const provider = ConfigProvider.fromUnknown({
 *   PRACTICE_REVIEW_HUB_DATA_DIR: "/var/lib/practice-review-hub",
 *   PRACTICE_REVIEW_HUB_TIME_ZONE: "America/Chicago"
 * })
 * Effect.runPromise(ReviewNoticeConfigFromEnv.pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider)))
 *   .then(({ dataDirectory }) => console.log(dataDirectory)) // "/var/lib/practice-review-hub"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const ReviewNoticeConfigFromEnv: Effect.Effect<ReviewNoticeConfig, Config.ConfigError | S.SchemaError> =
  Config.all({
    claudeFolder: Config.option(Config.String("PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER")),
    dataDirectory: ReviewHubDataDirectoryFromEnv,
    timeZone: Config.String("PRACTICE_REVIEW_HUB_TIME_ZONE"),
  }).pipe(Effect.flatMap(S.decodeEffect(ReviewNoticeConfig)));

/**
 * Command-line flags of `notice`: `--data-dir` and `--time-zone`, falling
 * back to `PRACTICE_REVIEW_HUB_DATA_DIR` and `PRACTICE_REVIEW_HUB_TIME_ZONE`,
 * and the optional `--claude-folder`, falling back to
 * `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER`.
 *
 * **Details**
 *
 * The mailbox connection is not a flag: it comes from the
 * `PRACTICE_REVIEW_NOTICE_*` environment variables, which `op run` resolves.
 * When neither `--claude-folder` nor its variable is set, `claudeFolder` is
 * none and the notice has no Claude Code link.
 *
 * **Example** (List the flags)
 *
 * ```ts
 * import { reviewNoticeFlags } from "@/hub/Config"
 *
 * console.log(Object.keys(reviewNoticeFlags)) // ["claudeFolder", "dataDirectory", "timeZone"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const reviewNoticeFlags = {
  claudeFolder: Flag.String("claude-folder").pipe(
    Flag.withFallbackConfig(Config.String("PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER")),
    Flag.optional,
    Flag.withDescription(
      "Absolute Windows folder on the attorney's PC, such as C:/Users/attorney/Review, that the email's Claude Code answer link opens."
    )
  ),
  dataDirectory: Flag.String("data-dir").pipe(
    Flag.withFallbackConfig(ReviewHubDataDirectoryFromEnv),
    Flag.withDescription("Directory of the hub's verdict, answer and item files.")
  ),
  timeZone: Flag.String("time-zone").pipe(
    Flag.withFallbackConfig(Config.String("PRACTICE_REVIEW_HUB_TIME_ZONE")),
    Flag.withDescription("IANA time zone the notice's day is counted in, such as America/Chicago.")
  ),
};
