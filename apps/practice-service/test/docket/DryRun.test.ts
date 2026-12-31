/**
 * Dry-run port proofs: the recording calendar and mailbox write nothing and
 * answer for what they recorded. Every value is synthetic.
 */

import { describe, expect } from "@effect/vitest"
import { assertSome } from "@effect/vitest/utils"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as S from "effect/Schema"

import { DocketCalendarEntry, DocketWrittenEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import { DocketCalendar, DocketIntakeError, DocketMailbox } from "@beep/law-practice-use-cases/DocketIntake"
import { LocalDate } from "@beep/schema/LocalDate"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { DocketDryRunPortsLive, DocketDryRunRecorder, prepareDryRun } from "@/docket/DryRun"

import { fixtureConfig } from "./support/Config.ts"
import { fixtureMessage } from "./support/Pipeline.ts"

const message = fixtureMessage({ messageId: "m1", receivedAt: "2030-01-09T10:00:00.000Z" })

const entry = DocketCalendarEntry.make({
  bodyText: "Synthetic fixture entry.",
  category: "Docket - unverified",
  date: LocalDate.make({ year: 2030, month: 4, day: 8 }),
  key: "docket:0f3a",
  kind: "due",
  subject: "[UNVERIFIED] Due Date: fixture response",
  tentative: true
})

const existing = DocketWrittenEntry.make({ eventId: "event-existing" })

const refuseWrite = () => fixtureDefect("a dry run wrote through to the ports below it")

const BelowLayer = Layer.merge(
  Layer.succeed(
    DocketCalendar,
    DocketCalendar.of({
      create: refuseWrite,
      findByKey: Effect.fnUntraced(function* (key) {
        return yield* Effect.succeed(key === "docket:existing" ? O.some(existing) : O.none())
      })
    })
  ),
  Layer.succeed(
    DocketMailbox,
    DocketMailbox.of({
      markEntered: refuseWrite,
      receivedSince: Effect.fnUntraced(function* () {
        return yield* Effect.succeed([message])
      }),
      sourceDocuments: Effect.fnUntraced(function* () {
        return yield* Effect.succeed([])
      })
    })
  )
)

const failedRemoval = PlatformError.badArgument({ description: "fixture", method: "remove", module: "FileSystem" })

const UnremovableLayer = Layer.merge(
  Layer.succeed(FileSystem.FileSystem, FileSystem.makeNoop({ remove: () => Effect.fail(failedRemoval) })),
  Path.layer
)

describe("@beep/practice-service docket dry run", () => {
  it.layer(DocketDryRunPortsLive.pipe(Layer.provide(BelowLayer)), { timeout: "10 seconds" })((it) => {
    it.effect(
      "records creates, finds what it recorded, asks the calendar below otherwise, and marks nothing",
      Effect.fnUntraced(function* () {
        const calendar = yield* DocketCalendar
        const mailbox = yield* DocketMailbox
        const recorder = yield* DocketDryRunRecorder

        const created = yield* calendar.create(entry)
        const recorded = yield* calendar.findByKey(entry.key)
        const below = yield* calendar.findByKey("docket:existing")
        yield* mailbox.markEntered(message)

        expect(created.eventId).toBe("docket:0f3a")
        assertSome(
          O.map(recorded, (written) => written.eventId),
          "docket:0f3a"
        )
        assertSome(below, existing)
        const entries1 = yield* recorder.entries
        expect(entries1).toStrictEqual([entry])
        const receivedSince2 = yield* mailbox.receivedSince(O.none())
        expect(receivedSince2).toStrictEqual([message])
        const sourceDocuments3 = yield* mailbox.sourceDocuments(message)
        expect(sourceDocuments3).toStrictEqual([])
      })
    )
  })

  it.layer(UnremovableLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "fails at stage store when the old dry-run directory cannot be removed",
      Effect.fnUntraced(function* () {
        const exit = yield* Effect.exit(prepareDryRun(fixtureConfig))

        assertSome(
          Exit.match(exit, {
            onFailure: (cause) =>
              O.map(O.filter(Cause.findErrorOption(cause), S.is(DocketIntakeError)), (error) => [
                error.stage,
                error.cause
              ]),
            onSuccess: () => O.none()
          }),
          ["store", "dry-run-directory"]
        )
      })
    )
  })
})
