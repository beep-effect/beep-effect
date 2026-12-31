/**
 * The dry run of the docket intake service: one full pipeline pass over a
 * throwaway copy of the state, where the calendar and the mailbox record what
 * would be written and write nothing.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"

import type { DocketCalendarEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import { DocketEntryKind, DocketWrittenEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import { DocketCategory } from "@beep/intake-domain/Docket/values/DocketCategory.value"
import type { DocketIntakeState } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketIntakeOutcome } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketEntryFlag } from "@beep/intake-domain/Docket/values/QuestionContext.value"
import { DocketRunId, makeDocketRunId, readDocketStateFile } from "@beep/law-practice-server/DocketIntake"
import { docketDayInZone } from "@beep/law-practice-use-cases/DailyNotice"
import type { DocketPollOptions } from "@beep/law-practice-use-cases/DocketIntake"
import {
  DocketCalendar,
  DocketIntake,
  DocketIntakeError,
  DocketIntakeStore,
  DocketMailbox,
  DocketPollReport
} from "@beep/law-practice-use-cases/DocketIntake"
import { LocalDateFromString } from "@beep/schema/LocalDate"

import { $PracticeServiceId } from "../internal/identity.ts"
import type { DocketIntakeAppConfig } from "./Config.ts"
import { seedCursor } from "./Cycle.ts"

const $I = $PracticeServiceId.create("docket/DryRun")

const DRY_RUN_DIRECTORY = "dry-run"

interface DocketDryRunRecorderShape {
  readonly entries: Effect.Effect<ReadonlyArray<DocketCalendarEntry>>
}

/**
 * What a dry run would have written to the calendar.
 *
 * **Example** (Reference the recorder)
 *
 * ```ts
 * import { DocketDryRunRecorder } from "@/docket/DryRun"
 *
 * console.log(DocketDryRunRecorder.key)
 * ```
 *
 * @category services
 */
export class DocketDryRunRecorder extends Context.Service<DocketDryRunRecorder, DocketDryRunRecorderShape>()(
  $I`DocketDryRunRecorder`
) {}

const recordedEntry = (key: string) => DocketWrittenEntry.make({ eventId: key })

/**
 * Calendar and mailbox ports that record instead of writing, over the ports
 * below them.
 *
 * **Details**
 *
 * `create` records the entry and returns a synthetic written entry whose
 * event id is the entry's key. `findByKey` finds a recorded entry first and
 * otherwise asks the calendar below, which only reads. `markEntered` does
 * nothing. Listing mail and reading attachments pass through.
 *
 * **Example** (Reference the recording ports)
 *
 * ```ts
 * import { DocketDryRunPortsLive } from "@/docket/DryRun"
 *
 * console.log(DocketDryRunPortsLive)
 * ```
 *
 * @category layers
 */
export const DocketDryRunPortsLive: Layer.Layer<
  DocketCalendar | DocketDryRunRecorder | DocketMailbox,
  never,
  DocketCalendar | DocketMailbox
> = Layer.effectContext(
  Effect.gen(function* () {
    const calendar = yield* DocketCalendar
    const mailbox = yield* DocketMailbox
    const recorded = yield* Ref.make(HashMap.empty<string, DocketCalendarEntry>())
    const order = yield* Ref.make(A.empty<DocketCalendarEntry>())

    return Context.make(DocketDryRunRecorder, DocketDryRunRecorder.of({ entries: Ref.get(order) })).pipe(
      Context.add(
        DocketCalendar,
        DocketCalendar.of({
          create: Effect.fn("DocketDryRun.create")(function* (entry) {
            yield* Ref.update(recorded, HashMap.set(entry.key, entry))
            yield* Ref.update(order, A.append(entry))
            return recordedEntry(entry.key)
          }),
          findByKey: Effect.fn("DocketDryRun.findByKey")(function* (key) {
            const got = yield* Ref.get(recorded)
            const own = HashMap.get(got, key)
            return O.isSome(own) ? O.some(recordedEntry(key)) : yield* calendar.findByKey(key)
          })
        })
      ),
      Context.add(
        DocketMailbox,
        DocketMailbox.of({
          markEntered: Effect.fn("DocketDryRun.markEntered")(function* () {
            yield* Effect.void
          }),
          receivedSince: mailbox.receivedSince,
          sourceDocuments: mailbox.sourceDocuments
        })
      )
    )
  })
)

class DocketDryRunEntry extends S.Opaque<DocketDryRunEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    messageId: S.OptionFromOptionalKey(S.NonEmptyString).annotateKey({
      description: "The message the entry is for; absent for an entry no outcome claims."
    }),
    kind: DocketEntryKind.annotateKey({ description: "Kind of entry." }),
    category: DocketCategory.annotateKey({ description: "The docket category it would carry." }),
    date: LocalDateFromString.annotateKey({ description: "The day it would fall on." }),
    flags: S.Array(DocketEntryFlag).annotateKey({ description: "Things the attorney should check." }),
    subject: S.NonEmptyString.annotateKey({ description: "The subject the service would write on the entry." })
  }).pipe(
    $I.annoteSchema("DocketDryRunEntry", {
      description:
        "One calendar entry a docket intake dry run would create, with its written-entry subject and never any message text, sender or subject."
    })
  )
) {}

/**
 * What a dry run found: a run id for the record, the pipeline's counts by
 * outcome, and every entry it would have created.
 *
 * **Example** (Read the report fields)
 *
 * ```ts
 * import { DocketDryRunReport } from "@/docket/DryRun"
 *
 * console.log(Object.keys(DocketDryRunReport.fields))
 * ```
 *
 * @category models
 */
export class DocketDryRunReport extends S.Opaque<DocketDryRunReport, { readonly brand: unique symbol }>()(
  S.Struct({
    runId: DocketRunId.annotateKey({ description: "Id of the dry run; nothing is journaled under it." }),
    dryRun: S.tag(true).annotateKey({ description: "Always true: nothing was written." }),
    ...DocketPollReport.fields,
    entries: S.Array(DocketDryRunEntry).annotateKey({ description: "Entries the pass would have created." })
  }).pipe($I.annoteSchema("DocketDryRunReport", { description: "What a docket intake dry run would have written." }))
) {}

type Owner = { readonly flags: ReadonlyArray<DocketEntryFlag>; readonly messageId: string }

const ownersOf: (outcome: DocketIntakeOutcome) => ReadonlyArray<readonly [string, Owner]> = DocketIntakeOutcome.match({
  DocketEntered: (outcome) =>
    A.map([outcome.entry, ...outcome.reminders], (entry) => [entry.eventId, outcome] as const),
  DocketNeedsReview: (outcome) => [[outcome.entry.eventId, outcome] as const],
  IntakeFailed: A.empty<readonly [string, Owner]>,
  NotDocketItem: A.empty<readonly [string, Owner]>
})

const entryReport =
  (owners: HashMap.HashMap<string, Owner>) =>
  (entry: DocketCalendarEntry): DocketDryRunEntry => {
    const owner = HashMap.get(owners, entry.key)
    return DocketDryRunEntry.make({
      category: entry.category,
      date: entry.date,
      flags: pipe(
        owner,
        O.map((value) => value.flags),
        O.getOrElse(A.empty)
      ),
      kind: entry.kind,
      messageId: O.map(owner, (value) => value.messageId),
      subject: entry.subject
    })
  }

/**
 * Empty the dry-run directory, a `dry-run` subdirectory of the state
 * directory, and read the real saved state without taking its lock.
 *
 * **Example** (Reference the preparation step)
 *
 * ```ts
 * import { prepareDryRun } from "@/docket/DryRun"
 *
 * console.log(prepareDryRun)
 * ```
 *
 * @category utilities
 */
export const prepareDryRun = Effect.fn("DocketIntakeApp.prepareDryRun")(function* (config: DocketIntakeAppConfig) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = path.join(config.stateDirectory, DRY_RUN_DIRECTORY)
  yield* fs
    .remove(directory, { force: true, recursive: true })
    .pipe(Effect.mapError(() => DocketIntakeError.make({ cause: "dry-run-directory", stage: "store" })))
  const saved = yield* readDocketStateFile(config.stateDirectory)
  return { directory, saved }
})

/**
 * One dry-run pass inside the dry-run wiring: copy the real saved state into
 * the throwaway store, seed the cursor on a first run, run the pipeline once
 * and report what it would have written.
 *
 * **Details**
 *
 * Both agents and the review loop run, so a dry run costs model calls. The
 * pass starts from the real cursor and ledger, so it previews exactly what
 * the next `poll` would do; the real state file, the real lock and the
 * journal are never touched. No digest is written.
 *
 * **Example** (Reference the dry-run pass)
 *
 * ```ts
 * import { dryRunCycle } from "@/docket/DryRun"
 *
 * console.log(dryRunCycle)
 * ```
 *
 * @category utilities
 */
export const dryRunCycle = Effect.fn("DocketIntakeApp.dryRunCycle")(function* (input: {
  readonly config: DocketIntakeAppConfig
  readonly options: DocketPollOptions
  readonly saved: DocketIntakeState
  readonly startAt: string
}) {
  const store = yield* DocketIntakeStore
  const intake = yield* DocketIntake
  const recorder = yield* DocketDryRunRecorder
  yield* store.save(input.saved)
  yield* seedCursor(input.startAt)
  const now = yield* DateTime.now

  const currentDay = Effect.map(DateTime.now, (at) => docketDayInZone(at, input.config.timeZone))
  const report = yield* intake.pollOnce(currentDay, input.options)
  const state = yield* store.load
  const owners = HashMap.fromIterable(A.flatMap(R.values(state.ledger), (record) => ownersOf(record.outcome)))
  const entries1 = yield* recorder.entries
  const entries = A.map(entries1, entryReport(owners))
  yield* Effect.logInfo("docket intake dry run finished", {
    processed: report.processed,
    seen: report.seen,
    wouldCreate: A.length(entries)
  })
  return DocketDryRunReport.make({ ...report, dryRun: true, entries, runId: makeDocketRunId(now) })
})
