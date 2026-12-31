/**
 * The real docket intake pipeline over in-memory ports, for the app's cycle
 * and command proofs. Every fixture is synthetic.
 */

import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"

import type { DocketCalendarEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import { DocketWrittenEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import {
  DocketIntakeState,
  ParalegalDocketEntry,
  ParalegalRevision,
  SecretaryReview
} from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketMessage } from "@beep/intake-domain/Docket/values/DocketMessage.value"
import { DocketResponsePeriod } from "@beep/intake-domain/Docket/values/DocketResponsePeriod.value"
import {
  DocketFileStoreOptions,
  DocketJournalingPortsLive,
  DocketMatterLookupUnavailableLive,
  makeDocketFileJournalLayer,
  makeDocketFileStoreLayer
} from "@beep/law-practice-server/DocketIntake"
import type { DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake"
import {
  DocketCalendar,
  DocketIntakeConfig,
  DocketIntakeError,
  DocketIntakeStore,
  DocketMailbox,
  DocketModelAccess,
  DocketParalegal,
  DocketSecretary,
  makeDocketIntakeLayer
} from "@beep/law-practice-use-cases/DocketIntake"
import { LocalDate } from "@beep/schema/LocalDate"
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"

import { DocketDryRunPortsLive } from "@/docket/DryRun"

export const MAILBOX = "docket@fixture.invalid"
export const STATE_DIRECTORY = "/fixture/state/docket-intake"

type PipelineHarnessShape = {
  readonly entries: Ref.Ref<HashMap.HashMap<string, DocketCalendarEntry>>

  readonly listingFailures: Ref.Ref<ReadonlyArray<boolean>>

  readonly listings: Ref.Ref<number>

  readonly listed: Deferred.Deferred<void>

  readonly marked: Ref.Ref<ReadonlyArray<string>>

  readonly messages: Ref.Ref<ReadonlyArray<DocketMessage>>

  readonly modelAnswers: Ref.Ref<ReadonlyArray<O.Option<DocketModelAccessError>>>

  readonly modelChecks: Ref.Ref<number>

  readonly beforeParalegal: Ref.Ref<Effect.Effect<void, DocketIntakeError>>

  readonly state: Ref.Ref<DocketIntakeState>
}

export class PipelineHarness extends Context.Service<PipelineHarness, PipelineHarnessShape>()(
  "@beep/practice-service/test/docket/support/Pipeline/PipelineHarness"
) {}

const HarnessLayer = Layer.effect(
  PipelineHarness,
  Effect.gen(function* () {
    return PipelineHarness.of({
      entries: yield* Ref.make(HashMap.empty<string, DocketCalendarEntry>()),
      listingFailures: yield* Ref.make<ReadonlyArray<boolean>>([]),
      listed: yield* Deferred.make<void>(),
      listings: yield* Ref.make(0),
      marked: yield* Ref.make<ReadonlyArray<string>>([]),
      messages: yield* Ref.make<ReadonlyArray<DocketMessage>>([message]),
      modelAnswers: yield* Ref.make<ReadonlyArray<O.Option<DocketModelAccessError>>>([]),
      modelChecks: yield* Ref.make(0),
      beforeParalegal: yield* Ref.make<Effect.Effect<void, DocketIntakeError>>(Effect.void),
      state: yield* Ref.make(DocketIntakeState.make({}))
    })
  })
)

const CITED = "Mailed January 8, 2030. A response is due within three months, by April 8, 2030"

/** A synthetic message that states its dates; the fixture agents enter it as a docket item. */
export const fixtureMessage = (input: { readonly messageId: string; readonly receivedAt: string }) =>
  DocketMessage.make({
    bodyText: `Synthetic fixture body mentioning FIX-0001. ${CITED}.`,
    messageId: input.messageId,
    receivedAt: input.receivedAt,
    receivedDate: LocalDate.make({ year: 2030, month: 1, day: 9 })
  })

const message = fixtureMessage({ messageId: "m1", receivedAt: "2030-01-09T10:00:00.000Z" })

const MAIL_DATE = LocalDate.make({ year: 2030, month: 1, day: 8 })
const THREE_MONTHS = DocketResponsePeriod.make({ amount: 3, unit: "months" })

const agreeingReview = SecretaryReview.make({
  isDocketItem: true,
  mailDate: O.some(MAIL_DATE),
  matterReferences: ["FIX-0001"],
  notes: "Fixture review.",
  responsePeriod: O.some(THREE_MONTHS)
})

const written = (key: string): DocketWrittenEntry =>
  DocketWrittenEntry.make({ eventId: S.NonEmptyString.make(`event:${key}`) })

const MailboxCalendarLayer = Layer.mergeAll(
  Layer.effect(
    DocketMailbox,
    Effect.gen(function* () {
      const harness = yield* PipelineHarness
      return DocketMailbox.of({
        markEntered: Effect.fnUntraced(function* (marked) {
          yield* Ref.update(harness.marked, A.append(marked.messageId))
        }),
        receivedSince: Effect.fn("FakeMailbox.receivedSince")(function* () {
          yield* Ref.update(harness.listings, (count) => count + 1)
          yield* Deferred.succeed(harness.listed, undefined)
          const pending = yield* Ref.getAndUpdate(harness.listingFailures, A.drop(1))
          if (A.contains(A.take(pending, 1), true)) {
            return yield* DocketIntakeError.make({ cause: "transport", stage: "mailbox" })
          }
          return yield* Ref.get(harness.messages)
        }),
        sourceDocuments: Effect.fnUntraced(function* () {
          return yield* Effect.succeed(A.empty())
        })
      })
    })
  ),
  Layer.effect(
    DocketCalendar,
    Effect.gen(function* () {
      const harness = yield* PipelineHarness
      return DocketCalendar.of({
        create: Effect.fn("FakeCalendar.create")(function* (entry) {
          yield* Ref.update(harness.entries, HashMap.set(entry.key, entry))
          return written(entry.key)
        }),
        findByKey: Effect.fn("FakeCalendar.findByKey")(function* (key) {
          const got = yield* Ref.get(harness.entries)
          return O.map(HashMap.get(got, key), () => written(key))
        })
      })
    })
  )
)

const AgentsLayer = Layer.mergeAll(
  Layer.effect(
    DocketModelAccess,
    Effect.gen(function* () {
      const harness = yield* PipelineHarness
      return DocketModelAccess.of({
        check: Effect.gen(function* () {
          yield* Ref.update(harness.modelChecks, (count) => count + 1)
          const answers = yield* Ref.getAndUpdate(harness.modelAnswers, A.drop(1))
          yield* O.match(O.flatten(A.head(answers)), {
            onNone: () => Effect.void,
            onSome: (error) => Effect.fail(error)
          })
        })
      })
    })
  ),
  Layer.effect(
    DocketParalegal,
    Effect.gen(function* () {
      const harness = yield* PipelineHarness
      return DocketParalegal.of({
        enter: Effect.fnUntraced(function* () {
          yield* harness.beforeParalegal.pipe(Ref.get, Effect.flatten)
          return ParalegalDocketEntry.make({
            citedText: O.some(CITED),
            mailDate: O.some(MAIL_DATE),
            matterReferences: ["FIX-0001"],
            rationale: "States a due date.",
            responsePeriod: O.some(THREE_MONTHS),
            statedDueDate: LocalDate.makeOption({ year: 2030, month: 4, day: 8 }),
            title: "Due Date: fixture response"
          })
        }),

        revise: Effect.fnUntraced(function* (input) {
          return yield* Effect.succeed(ParalegalRevision.make({ entry: input.previous }))
        })
      })
    })
  ),
  Layer.succeed(
    DocketSecretary,
    DocketSecretary.of({
      critique: Effect.fnUntraced(function* () {
        return yield* Effect.succeed([])
      }),
      reread: Effect.fnUntraced(function* () {
        return yield* Effect.succeed(agreeingReview)
      }),
      review: Effect.fnUntraced(function* () {
        return yield* Effect.succeed(agreeingReview)
      })
    })
  ),
  DocketMatterLookupUnavailableLive
)

const RefStoreLayer = Layer.effect(
  DocketIntakeStore,
  Effect.gen(function* () {
    const harness = yield* PipelineHarness
    return DocketIntakeStore.of({
      load: Ref.get(harness.state),
      save: Effect.fnUntraced(function* (state) {
        yield* Ref.set(harness.state, state)
      })
    })
  })
)

const ProcSelfFileSystemLayer = Layer.effect(
  FileSystem.FileSystem,
  Effect.gen(function* () {
    const memory = yield* MemoryFileSystem.make
    yield* memory.makeDirectory("/proc", { recursive: true })
    yield* memory.symlink("4242", "/proc/self")
    return memory
  }).pipe(Effect.orDie)
)

/** An in-memory file system that looks like Linux, and POSIX paths, for the digest archive. */
export const FilesLayer = Layer.merge(ProcSelfFileSystemLayer, Path.layer)

/** The Bun crypto service, for layers a test builds beside the pipeline. */
export const CryptoLayer = BunCrypto.layer

const storeOptions = (directory: string) => DocketFileStoreOptions.make({ directory })

const JournaledPortsLayer = DocketJournalingPortsLive.pipe(
  Layer.provide(MailboxCalendarLayer),
  Layer.provideMerge(makeDocketFileJournalLayer(storeOptions(STATE_DIRECTORY)))
)

/**
 * The pipeline, its store and its write journal over the in-memory ports; the
 * harness and the in-memory file system are exposed for assertions.
 */
export const PipelineLayer = makeDocketIntakeLayer(DocketIntakeConfig.make({ mailbox: MAILBOX })).pipe(
  Layer.provideMerge(JournaledPortsLayer),
  Layer.provideMerge(Layer.merge(AgentsLayer, RefStoreLayer)),
  Layer.provideMerge(FilesLayer),
  Layer.provide(BunCrypto.layer),
  Layer.provideMerge(HarnessLayer)
)

/**
 * The dry-run pipeline: recording ports over the harness mailbox and
 * calendar, and a file store in the given directory of the in-memory file
 * system.
 */
export const dryRunPipelineLayer = (directory: string) =>
  makeDocketIntakeLayer(DocketIntakeConfig.make({ mailbox: MAILBOX })).pipe(
    Layer.provideMerge(DocketDryRunPortsLive.pipe(Layer.provide(MailboxCalendarLayer))),
    Layer.provideMerge(Layer.merge(AgentsLayer, makeDocketFileStoreLayer(storeOptions(directory)))),
    Layer.provideMerge(FilesLayer),
    Layer.provide(BunCrypto.layer),
    Layer.provideMerge(HarnessLayer)
  )
