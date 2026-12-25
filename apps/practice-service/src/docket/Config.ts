/**
 * Environment configuration of docket intake.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import { DocketReviewConfig, ReviewMaxRounds } from "@beep/law-practice-use-cases/DocketIntake";
import { loadM365AppOnlyEnv, M365AppOnlyConfigInput } from "@beep/m365";
import { UnitInterval } from "@beep/schema/UnitInterval";
import { XdgBase } from "@beep/xdg/XdgBase";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ReviewHubDataDirectoryFromEnv } from "../Settings.ts";
import type { M365EnvError } from "@beep/m365";

const $I = $PracticeServiceId.create("docket/Config");

const PositiveCount = S.Int.check(S.isGreaterThan(0));
const PositiveCountFromString = S.FiniteFromString.pipe(S.decodeTo(PositiveCount));
const ReviewMaxRoundsFromString = S.FiniteFromString.pipe(S.decodeTo(ReviewMaxRounds));
const UnitIntervalFromString = S.FiniteFromString.pipe(S.decodeTo(UnitInterval));

/**
 * **Example** (Read the schema fields)
 *
 * ```ts
 * import { DocketIntakeAppConfig } from "@/docket/Config"
 *
 * console.log(Object.keys(DocketIntakeAppConfig.fields))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocketIntakeAppConfig extends S.Opaque<DocketIntakeAppConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    appOnly: M365AppOnlyConfigInput.annotateKey({
      description: "Microsoft 365 application and certificate the mailbox is read with; the key is never printed.",
    }),
    docketSheetCsv: S.Option(S.NonEmptyString).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "CSV export of the attorney's docket sheet to cross-check against; no cross-check when absent.",
    }),
    kgBundleDirectory: S.Option(S.NonEmptyString).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Practice knowledge-graph bundle directory for the matter lookup; no lookup when absent.",
    }),
    mailbox: S.NonEmptyString.annotateKey({ description: "Watched mailbox user id or address; never logged." }),
    maxConsecutiveFailures: PositiveCount.annotateKey({
      description: "Poll cycles that may fail in a row before docket intake stops.",
    }),
    reviewHubDirectory: S.Option(S.NonEmptyString).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Review hub data directory the needs-review questions are stored in; no questions when absent.",
    }),
    reviewAcceptThreshold: UnitInterval.annotateKey({
      description: "Confidence score, from 0 to 1, a review round must reach for an item to be accepted.",
    }),
    reviewMaxRounds: ReviewMaxRounds.annotateKey({
      description: "Review rounds, from 1 to 10, after which an item that was not accepted is flagged.",
    }),
    reviewNegatives: S.Boolean.annotateKey({
      description: "Whether the secretary also reviews messages the paralegal found nothing to docket in.",
    }),
    startAt: S.Option(S.DateTimeUtc).annotateKey({
      description: "Receipt time to start from on a first run; the time of that run when absent.",
    }),
    stateDirectory: S.NonEmptyString.annotateKey({
      description: "Directory of the state file, the status file and the digests.",
    }),
    timeZone: S.TimeZoneNamed.annotateKey({ description: "IANA time zone of the practice." }),
  }).pipe($I.annoteSchema("DocketIntakeAppConfig", { description: "Resolved settings of docket intake." }))
) {}

const DEFAULT_MAX_CONSECUTIVE_FAILURES = 6;

const DEFAULT_REVIEW = DocketReviewConfig.make({});

const STATE_SUFFIX = "beep/docket-intake";

/**
 * Directory of the docket state, from `DOCKET_INTAKE_STATE_DIR`, or
 * `beep/docket-intake` in the user's state directory.
 *
 * **Details**
 *
 * It is read on its own as well, so that a docket intake whose other settings
 * are wrong can still record that it stopped.
 *
 * **Example** (Read the directory)
 *
 * ```ts
 * import * as ConfigProvider from "effect/ConfigProvider"
 * import * as Effect from "effect/Effect"
 * import { DocketStateDirectoryFromEnv } from "@/docket/Config"
 *
 * const provider = ConfigProvider.fromUnknown({ DOCKET_INTAKE_STATE_DIR: "/var/lib/docket-intake" })
 * console.log(Effect.runSync(DocketStateDirectoryFromEnv.parse(provider))) // "/var/lib/docket-intake"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const DocketStateDirectoryFromEnv: Config.Config<string> = Config.NonEmptyString("DOCKET_INTAKE_STATE_DIR").pipe(
  Config.orElse(() =>
    XdgBase.require("state").pipe(Config.map((root) => `${Str.replace(/\/+$/u, "")(root)}/${STATE_SUFFIX}`))
  )
);

const settings = Config.all({
  docketSheetCsv: Config.option(Config.NonEmptyString("DOCKET_INTAKE_DOCKET_SHEET_CSV")),
  kgBundleDirectory: Config.option(Config.NonEmptyString("DOCKET_INTAKE_KG_BUNDLE_DIR")),
  maxConsecutiveFailures: Config.schema(PositiveCountFromString, "DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES").pipe(
    Config.withDefault(DEFAULT_MAX_CONSECUTIVE_FAILURES)
  ),
  reviewHubDirectory: Config.option(ReviewHubDataDirectoryFromEnv),
  reviewAcceptThreshold: Config.schema(UnitIntervalFromString, "DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD").pipe(
    Config.withDefault(DEFAULT_REVIEW.acceptThreshold)
  ),
  reviewMaxRounds: Config.schema(ReviewMaxRoundsFromString, "DOCKET_INTAKE_REVIEW_MAX_ROUNDS").pipe(
    Config.withDefault(DEFAULT_REVIEW.maxRounds)
  ),
  reviewNegatives: Config.Boolean("DOCKET_INTAKE_REVIEW_NEGATIVES").pipe(Config.withDefault(true)),
  startAt: Config.option(Config.schema(S.DateTimeUtcFromString, "DOCKET_INTAKE_START_AT")),
  stateDirectory: DocketStateDirectoryFromEnv,
  timeZone: Config.schema(S.TimeZoneNamedFromString, "DOCKET_INTAKE_TIME_ZONE"),
});

/**
 * The docket intake settings, read from the environment.
 *
 * **Details**
 *
 * The time zone has no default: a missing or unknown zone is a configuration
 * error. The mailbox and its certificate come from the shared Microsoft 365
 * loader, which refuses a blank value, an unresolved `op://` reference and a
 * thumbprint that is not 64 hex digits.
 *
 * **Example** (Reference the environment config)
 *
 * ```ts
 * import { DocketIntakeAppConfigFromEnv } from "@/docket/Config"
 *
 * console.log(DocketIntakeAppConfigFromEnv)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const DocketIntakeAppConfigFromEnv: Effect.Effect<DocketIntakeAppConfig, Config.ConfigError | M365EnvError> =
  Effect.gen(function* () {
    const connection = yield* loadM365AppOnlyEnv("DOCKET_INTAKE");
    const values = yield* settings;
    return DocketIntakeAppConfig.make({ ...values, appOnly: connection.appOnly, mailbox: connection.mailbox });
  }).pipe(Effect.withSpan("DocketIntakeAppConfig.fromEnv"));
