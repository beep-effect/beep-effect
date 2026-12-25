/**
 * Settings the loops of `serve` share: which loops run, and the review hub's
 * data directory.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import * as Config from "effect/Config";
import * as S from "effect/Schema";

const $I = $PracticeServiceId.create("Settings");

/**
 * **Example** (Switch on the hub alone)
 *
 * ```ts
 * import { PracticeServiceSwitches } from "@/Settings"
 *
 * const switches = PracticeServiceSwitches.make({ docketIntake: false, notice: false, reviewHub: true })
 * console.log(switches.reviewHub) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PracticeServiceSwitches extends S.Opaque<PracticeServiceSwitches, { readonly brand: unique symbol }>()(
  S.Struct({
    docketIntake: S.Boolean.annotateKey({ description: "Whether `serve` polls the docket mailbox." }),
    notice: S.Boolean.annotateKey({ description: "Whether `serve` sends the daily notice." }),
    reviewHub: S.Boolean.annotateKey({ description: "Whether `serve` serves the review hub's MCP endpoint." }),
  }).pipe($I.annoteSchema("PracticeServiceSwitches", { description: "Which loops `serve` runs." }))
) {}

/**
 * The switches, read from the environment.
 *
 * **Details**
 *
 * `PRACTICE_SERVICE_DOCKET_INTAKE` and `PRACTICE_SERVICE_NOTICE` are off when
 * unset, so a new installation neither writes to the calendar nor sends an
 * email. `PRACTICE_SERVICE_REVIEW_HUB` is on when unset. A value that is not
 * a boolean is a configuration error, never read as off.
 *
 * **Example** (Read the defaults)
 *
 * ```ts
 * import * as ConfigProvider from "effect/ConfigProvider"
 * import * as Effect from "effect/Effect"
 * import { PracticeServiceSwitchesFromEnv } from "@/Settings"
 *
 * const switches = Effect.runSync(PracticeServiceSwitchesFromEnv.parse(ConfigProvider.fromUnknown({})))
 * console.log(switches.docketIntake, switches.notice, switches.reviewHub) // false false true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const PracticeServiceSwitchesFromEnv: Config.Config<PracticeServiceSwitches> = Config.all({
  docketIntake: Config.Boolean("PRACTICE_SERVICE_DOCKET_INTAKE").pipe(Config.withDefault(false)),
  notice: Config.Boolean("PRACTICE_SERVICE_NOTICE").pipe(Config.withDefault(false)),
  reviewHub: Config.Boolean("PRACTICE_SERVICE_REVIEW_HUB").pipe(Config.withDefault(true)),
}).pipe(Config.map((values) => PracticeServiceSwitches.make(values)));

/**
 * Directory of the review hub's verdict, answer and item files, from
 * `PRACTICE_REVIEW_HUB_DATA_DIR`.
 *
 * **Details**
 *
 * The hub serves the questions stored there, docket intake stores them there
 * and the notice counts them there.
 *
 * **Example** (Read the directory)
 *
 * ```ts
 * import * as ConfigProvider from "effect/ConfigProvider"
 * import * as Effect from "effect/Effect"
 * import { ReviewHubDataDirectoryFromEnv } from "@/Settings"
 *
 * const provider = ConfigProvider.fromUnknown({ PRACTICE_REVIEW_HUB_DATA_DIR: "/var/lib/practice-review-hub" })
 * console.log(Effect.runSync(ReviewHubDataDirectoryFromEnv.parse(provider))) // "/var/lib/practice-review-hub"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const ReviewHubDataDirectoryFromEnv: Config.Config<string> =
  Config.NonEmptyString("PRACTICE_REVIEW_HUB_DATA_DIR");
