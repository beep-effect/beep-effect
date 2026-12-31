/**
 * When the daily notice is attempted.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Cause from "effect/Cause"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"

import { NoticeMailboxError, docketDayInZone } from "@beep/law-practice-use-cases/DailyNotice"

const NOTICE_TIME = { hour: 8, minute: 30, second: 0, millisecond: 0 }
const LOOK_INTERVAL = Duration.minutes(1)

/**
 * Attempt the notice once a day, at 08:30 in the given time zone.
 *
 * **Details**
 *
 * It never ends by itself. A start before 08:30 waits. A start after 08:30
 * attempts today's notice at once; the claim file of the day keeps a second
 * one from being sent. The clock is read again at least once a minute, so a
 * daylight saving change or a machine that slept does not move the time.
 *
 * **Gotchas**
 *
 * An attempt that fails is logged and not repeated that day: the notice may
 * already have been sent.
 *
 * **Example** (Reference the schedule)
 *
 * ```ts
import * as Cause from "effect/Cause"
 * import * as DateTime from "effect/DateTime"
 * import * as Effect from "effect/Effect"
 * import { attemptDaily } from "@/notice/Schedule"
 *
 * const loop = attemptDaily({ attempt: Effect.void, timeZone: DateTime.zoneMakeNamedUnsafe("America/Chicago") })
 * console.log(Effect.isEffect(loop)) // true
 * ```
 *
 * @category workflows
 */
export const attemptDaily = Effect.fn("ReviewNotice.attemptDaily")(function* <E, R>(options: {
  readonly attempt: Effect.Effect<void, E, R>
  readonly timeZone: DateTime.TimeZone
}) {
  const lastAttempt = yield* Ref.make(O.none<string>())
  const attempt = Effect.catchCause(options.attempt, (cause) =>
    Effect.logError("daily notice failed; the next attempt is tomorrow", {
      label: O.match(Cause.findErrorOption(cause), {
        onNone: () => (Cause.hasDies(cause) ? "defect" : "interrupted"),
        onSome: (error) => (S.is(NoticeMailboxError)(error) ? error.operation : "delivery")
      })
    })
  )

  const look = Effect.gen(function* () {
    const now = yield* DateTime.now
    const dueAt = now.pipe(DateTime.setZone(options.timeZone), DateTime.setParts(NOTICE_TIME))
    if (DateTime.isLessThan(now, dueAt)) {
      return Duration.min(LOOK_INTERVAL, DateTime.distance(now, dueAt))
    }
    const today = docketDayInZone(now, options.timeZone).toISOString()
    const previous = yield* Ref.getAndSet(lastAttempt, O.some(today))
    if (!O.contains(previous, today)) {
      yield* attempt
    }
    return LOOK_INTERVAL
  })

  return yield* look.pipe(Effect.flatMap(Effect.sleep), Effect.forever)
})
