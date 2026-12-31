/**
 * The daily notice's schedule on the test clock, in a time zone with daylight
 * saving time. In 2030 America/Chicago moves its clocks on March 10 and on
 * November 3, so 08:30 is 14:30 UTC in winter and 13:30 UTC in summer.
 */

import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as DateTime from "effect/DateTime"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import * as TestClock from "effect/testing/TestClock"

import { NoticeMailboxError } from "@beep/law-practice-use-cases/DailyNotice"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { attemptDaily } from "@/notice/Schedule"

import { asleepUntil } from "../support/Eventually.ts"
import { CapturedLogs, CapturedLogsLayer } from "../support/Logs.ts"

const CHICAGO = DateTime.zoneMakeNamedUnsafe("America/Chicago")
const ONE_MINUTE = 60_000
const FAILED = "daily notice failed; the next attempt is tomorrow"

const startAt = Effect.fnUntraced(function* (
  start: string,
  outcome: (attempts: number) => Effect.Effect<void, NoticeMailboxError | string> = () => Effect.void
) {
  const startMillis = DateTime.toEpochMillis(DateTime.makeUnsafe(start))
  yield* TestClock.setTime(startMillis)
  const attempts = yield* Ref.make<ReadonlyArray<string>>([])
  const attempt = Effect.gen(function* () {
    const now = yield* DateTime.now
    const made = yield* Ref.updateAndGet(attempts, A.append(DateTime.formatIso(now)))
    yield* outcome(A.length(made))
  })
  yield* Effect.forkChild(attemptDaily({ attempt, timeZone: CHICAGO }))
  yield* asleepUntil(startMillis + ONE_MINUTE)
  return attempts
})

const attemptsWithin = Effect.fnUntraced(function* (start: string, wait: Duration.Input) {
  const attempts = yield* startAt(start)
  yield* TestClock.adjust(wait)
  return yield* Ref.get(attempts)
})

describe("@beep/practice-service daily notice schedule", () => {
  for (const [failure, label] of [
    [Effect.fail("private-sentinel"), "delivery"],
    [Effect.interrupt, "interrupted"]
  ] satisfies ReadonlyArray<[Effect.Effect<never, string>, string]>) {
    it.layer(CapturedLogsLayer)((it) => {
      it.effect(
        `logs only the ${label} label for an unsuccessful notice`,
        Effect.fnUntraced(function* () {
          const logs = yield* CapturedLogs
          yield* startAt("2030-01-09T14:29:00Z", () => failure)
          yield* TestClock.adjust("1 minute")
          const lines = yield* logs.named(FAILED)
          expect(lines).toStrictEqual([{ level: "Error", parts: [FAILED, { label }] }])
        })
      )
    })
  }
  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "waits until 08:30 when it starts earlier in the day",
      Effect.fnUntraced(function* () {
        const attempts = yield* startAt("2030-01-09T14:00:00Z")
        yield* TestClock.adjust("29 minutes")
        const before = yield* Ref.get(attempts)
        yield* TestClock.adjust("1 minute")
        const after = yield* Ref.get(attempts)

        expect(before).toStrictEqual([])
        expect(after).toStrictEqual(["2030-01-09T14:30:00.000Z"])
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "attempts at 08:30 to the second when it starts between two minutes",
      Effect.fnUntraced(function* () {
        const attempts = yield* startAt("2030-01-09T14:28:20Z")
        yield* TestClock.adjust("2 minutes")
        const made = yield* Ref.get(attempts)

        expect(made).toStrictEqual(["2030-01-09T14:30:00.000Z"])
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "attempts at once when it starts after 08:30, and not again that day",
      Effect.fnUntraced(function* () {
        const made = yield* attemptsWithin("2030-01-09T20:00:00Z", "9 hours")

        expect(made).toStrictEqual(["2030-01-09T20:00:00.000Z"])
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "keeps 08:30 local time over the day the clocks go forward",
      Effect.fnUntraced(function* () {
        const made = yield* attemptsWithin("2030-03-09T14:00:00Z", "24 hours")

        expect(made).toStrictEqual(["2030-03-09T14:30:00.000Z", "2030-03-10T13:30:00.000Z"])
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "keeps 08:30 local time over the day the clocks go back",
      Effect.fnUntraced(function* () {
        const made = yield* attemptsWithin("2030-11-02T13:00:00Z", "26 hours")

        expect(made).toStrictEqual(["2030-11-02T13:30:00.000Z", "2030-11-03T14:30:00.000Z"])
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "logs a failed or a dying attempt once and tries again the next day",
      Effect.fnUntraced(function* () {
        const logs = yield* CapturedLogs
        const attempts = yield* startAt("2030-01-09T14:00:00Z", (made) =>
          made === 1 ? Effect.fail(NoticeMailboxError.make({ operation: "send" })) : fixtureDefect("fixture defect")
        )
        yield* TestClock.adjust("12 hours")
        const firstDay = yield* Ref.get(attempts)
        const linesFirstDay = yield* logs.named(FAILED)
        yield* TestClock.adjust("13 hours")
        const secondDay = yield* Ref.get(attempts)
        const lines = yield* logs.named(FAILED)

        expect(firstDay).toStrictEqual(["2030-01-09T14:30:00.000Z"])
        expect(linesFirstDay).toStrictEqual([{ level: "Error", parts: [FAILED, { label: "send" }] }])
        expect(secondDay).toStrictEqual(["2030-01-09T14:30:00.000Z", "2030-01-10T14:30:00.000Z"])
        expect(lines).toStrictEqual([
          { level: "Error", parts: [FAILED, { label: "send" }] },
          { level: "Error", parts: [FAILED, { label: "defect" }] }
        ])
      })
    )
  })
})
