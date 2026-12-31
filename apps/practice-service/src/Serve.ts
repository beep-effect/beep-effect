/**
 * The always-on program: docket intake, the review hub and the daily notice
 * side by side in one process.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Cause from "effect/Cause"
import * as Config from "effect/Config"
import type * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"

import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { DocketIntakeError, DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake"
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore"
import { M365EnvError, m365AppOnlyEnvNames } from "@beep/m365"

import { PracticeServiceCommandError } from "./Errors.ts"
import type { PracticeServiceSwitches } from "./Settings.ts"
import { PracticeServiceSwitchesFromEnv, ReviewHubDataDirectoryFromEnv } from "./Settings.ts"
import type { PracticeServiceWiring } from "./Wiring.ts"
import { docketLoop } from "./docket/Loop.ts"
import { ReviewHubConfigFromEnv, ReviewNoticeConfigFromEnv } from "./hub/Config.ts"
import { prepareNotice } from "./notice/Notice.ts"
import { attemptDaily } from "./notice/Schedule.ts"

const HUB_RETRY_DELAY = Duration.seconds(30)
const fieldSettings: Readonly<Record<string, string>> = {
  allowedLogins: "PRACTICE_REVIEW_HUB_ALLOWED_LOGINS",
  apiToken: "PRACTICE_REVIEW_HUB_API_TOKEN",
  claudeFolder: "PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER",
  dataDirectory: "PRACTICE_REVIEW_HUB_DATA_DIR",
  port: "PORT",
  timeZone: "PRACTICE_REVIEW_HUB_TIME_ZONE"
}

const settingNames = HashSet.fromIterable([
  ...R.values(fieldSettings),
  ...R.values(m365AppOnlyEnvNames("DOCKET_INTAKE")),
  ...R.values(m365AppOnlyEnvNames("PRACTICE_REVIEW_NOTICE")),
  "DOCKET_INTAKE_DOCKET_SHEET_CSV",
  "DOCKET_INTAKE_KG_BUNDLE_DIR",
  "DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD",
  "DOCKET_INTAKE_REVIEW_MAX_ROUNDS",
  "DOCKET_INTAKE_REVIEW_NEGATIVES",
  "DOCKET_INTAKE_START_AT",
  "DOCKET_INTAKE_STATE_DIR",
  "DOCKET_INTAKE_TIME_ZONE",
  "HOME",
  "XDG_STATE_HOME"
])

const settingLabel = (name: string) => (HashSet.has(settingNames, name) ? `settings: ${name}` : "settings")

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "invalid" })

const schemaLabel = (error: S.SchemaError) => {
  const key = formatIssue(error.issue).issues[0]?.path?.[0]
  return typeof key === "string" ? settingLabel(O.getOrElse(R.get(fieldSettings, key), () => key)) : "settings"
}

const failureLabel = (cause: Cause.Cause<unknown>, fallback: string) =>
  O.match(Cause.findErrorOption(cause), {
    onNone: () => (Cause.hasDies(cause) ? "defect" : "interrupted"),
    onSome: (error) => {
      if (error instanceof Config.ConfigError) {
        return S.isSchemaError(error.cause) ? schemaLabel(error.cause) : "settings source"
      }
      if (S.isSchemaError(error)) return schemaLabel(error)
      if (S.is(M365EnvError)(error)) return settingLabel(error.setting)
      if (S.is(DocketModelAccessError)(error)) return `model: ${error.problem}`
      if (S.is(DocketIntakeError)(error)) return error.stage
      if (S.is(ReviewItemStoreError)(error)) return `store: ${error.operation}`
      return fallback
    }
  })

type ServeOptions<E1, R1, E2, R2, E3, R3, E4, R4> = {
  readonly intervalMinutes: number
  readonly since: O.Option<DateTime.Utc>
  readonly wiring: PracticeServiceWiring<E1, R1, E2, R2, E3, R3, E4, R4>
}

const supervised = <E, R>(loop: string, program: Effect.Effect<void, E, R>) =>
  Effect.catchCause(program, (cause) =>
    Effect.logError("practice service loop stopped", { loop, label: failureLabel(cause, "startup") })
  )

const runLoops = Effect.fnUntraced(function* <E1, R1, E2, R2, E3, R3, E4, R4>(
  { intervalMinutes, since, wiring }: ServeOptions<E1, R1, E2, R2, E3, R3, E4, R4>,
  switches: PracticeServiceSwitches
) {
  const scope = yield* Effect.scope
  const reviewStores = yield* ReviewHubDataDirectoryFromEnv.pipe(
    Effect.flatMap((dataDirectory) =>
      Layer.buildWithScope(
        makeReviewFilesLayer({ config: ReviewFilesConfig.make({ dataDirectory }), verdictLog: wiring.verdictLog }),
        scope
      )
    ),
    Effect.cached
  )

  const hub = Effect.gen(function* () {
    const config = yield* ReviewHubConfigFromEnv
    const stores = yield* reviewStores
    return yield* Layer.launch(wiring.hub(config)).pipe(
      Effect.provide(stores),
      Effect.catchCause((cause) =>
        Effect.logError("review hub server ended; it starts again in 30 seconds", {
          label: failureLabel(cause, "server")
        })
      ),
      Effect.andThen(Effect.sleep(HUB_RETRY_DELAY)),
      Effect.forever
    )
  })

  const notice = Effect.gen(function* () {
    const config = yield* ReviewNoticeConfigFromEnv
    const stores = yield* reviewStores
    const { send } = yield* prepareNotice({ config, mailbox: wiring.mailbox })
    const attempt = send.pipe(
      Effect.provide(stores),
      Effect.flatMap((outcome) => Effect.logInfo("daily notice", outcome))
    )
    return yield* attemptDaily({ attempt, timeZone: config.timeZone })
  })

  const docket = docketLoop({ intake: wiring.intake, intervalMinutes, reviewStores, since })

  yield* Effect.all(
    [
      switches.docketIntake ? supervised("docket-intake", docket) : Effect.void,
      switches.notice ? supervised("notice", notice) : Effect.void,
      switches.reviewHub ? supervised("review-hub", hub) : Effect.void
    ],
    { concurrency: "unbounded", discard: true }
  )
})

/**
 * Run every loop that is switched on, until all of them have stopped.
 *
 * **Details**
 *
 * Each loop reads its own settings and runs in its own fiber. One that fails,
 * dies or misses a setting is logged once and never ends another. Docket
 * intake outlasts every outage of the mailbox and of the model. It stops on a
 * wrong setting, an unreadable store or a refused model key, and is then not
 * started again in the same process. The hub's server is started again 30
 * seconds after it ends. All fibers belong to the program's scope, so an
 * interrupt closes the server and releases the docket store's lock.
 *
 * **Gotchas**
 *
 * It refuses to start with every loop off (exit code 2), and fails once every
 * loop that is on has stopped (exit code 4).
 *
 * **Example** (Reference the program)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
 * import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
 * import { serve } from "@/Serve"
 * import { liveWiring } from "@/Wiring"
 *
 * console.log(Effect.isEffect(serve({ intervalMinutes: 5, since: O.none(), wiring: liveWiring }))) // true
 * ```
 *
 * @category workflows
 */
export const serve = Effect.fn("PracticeService.serve")(function* <E1, R1, E2, R2, E3, R3, E4, R4>(
  options: ServeOptions<E1, R1, E2, R2, E3, R3, E4, R4>
) {
  const switches = yield* PracticeServiceSwitchesFromEnv
  if (!switches.docketIntake && !switches.notice && !switches.reviewHub) {
    return yield* PracticeServiceCommandError.refused(
      "every loop is switched off; set PRACTICE_SERVICE_DOCKET_INTAKE, PRACTICE_SERVICE_NOTICE or PRACTICE_SERVICE_REVIEW_HUB to true"
    )
  }
  yield* Effect.scoped(runLoops(options, switches))
  return yield* PracticeServiceCommandError.stopped("every loop that is switched on has stopped")
})
