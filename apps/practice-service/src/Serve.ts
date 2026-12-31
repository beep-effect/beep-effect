/**
 * The always-on program: docket intake, the review hub and the daily notice
 * side by side in one process.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import type * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as O from "effect/Option"

import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"

import { PracticeServiceCommandError } from "./Errors.ts"
import { failureLabel } from "./FailureLabel.ts"
import type { PracticeServiceSwitches } from "./Settings.ts"
import { PracticeServiceSwitchesFromEnv, ReviewHubDataDirectoryFromEnv } from "./Settings.ts"
import type { PracticeServiceWiring } from "./Wiring.ts"
import { docketLoop } from "./docket/Loop.ts"
import { ReviewHubConfigFromEnv, ReviewNoticeConfigFromEnv } from "./hub/Config.ts"
import { prepareNotice } from "./notice/Notice.ts"
import { attemptDaily } from "./notice/Schedule.ts"

const HUB_RETRY_DELAY = Duration.seconds(30)
type ServeOptions<E1, R1, E2, R2, E3, R3, E4, R4> = {
  readonly intervalMinutes: number
  readonly since: O.Option<DateTime.Utc>
  readonly wiring: PracticeServiceWiring<E1, R1, E2, R2, E3, R3, E4, R4>
}

const supervised = <E, R>(loop: string, program: Effect.Effect<void, E, R>) =>
  Effect.catchCause(program, (cause) =>
    Effect.logError("practice service loop stopped", { loop, label: failureLabel("startup")(cause) })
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
          label: failureLabel("server")(cause)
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
 * import * as O from "effect/Option"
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
