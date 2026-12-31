/**
 * The review hub's questions from the poll cycle: with the hub configured,
 * every needs-review message in the ledger becomes one stored question that
 * says which email it is about, and a repeated cycle stores nothing new. The
 * data directory is a temporary directory on the tests' in-memory file
 * system; every message is synthetic.
 */

import { describe, expect } from "@effect/vitest"
import { assertNone, assertSome } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { ReviewSubmission, ReviewVerdict, SubmissionFailed, SubmissionReceipt } from "@beep/intake-domain"
import { DocketWrittenEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import {
  DocketIntakeState,
  DocketLedgerRecord,
  DocketNeedsReview,
  DocketNeedsReviewReason,
  IntakeFailed
} from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketEntryFlag } from "@beep/intake-domain/Docket/values/QuestionContext.value"
import { DocketCandidateDate, DocketCandidateDateSource } from "@beep/intake-domain/Docket/values/TrackedDate.value"
import { ReviewItem, ReviewItemId, isCurrentReviewItem } from "@beep/law-practice-domain"
import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { DocketQuestions, DocketQuestionsLive } from "@beep/law-practice-use-cases/DocketIntake"
import type { ReviewItemStoreShape } from "@beep/law-practice-use-cases/ReviewItemStore"
import { ReviewItemStore, ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore"
import { LocalDate } from "@beep/schema/LocalDate"
import { UnitInterval } from "@beep/schema/UnitInterval"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { pollCycle } from "@/docket/Cycle"
import {
  DocketQuestionPublisher,
  DocketQuestionPublisherFromSubmission,
  DocketQuestionPublisherLive,
  questionInput
} from "@/docket/Questions"

import { CapturedLogs, CapturedLogsLayer } from "../support/Logs.ts"
import { fixtureConfig } from "./support/Config.ts"
import { CryptoLayer, FilesLayer, PipelineHarness, PipelineLayer } from "./support/Pipeline.ts"

const encodeItems = S.encodeEffect(S.Array(ReviewItem))

const needsReview = DocketLedgerRecord.make({
  attempts: 1,
  outcome: DocketNeedsReview.make({
    entry: DocketWrittenEntry.make({ eventId: "evt-needs-review" }),
    flags: ["dates-differ"],
    messageId: "m-review",
    reason: "agents-disagree"
  }),
  processedOn: LocalDate.make({ year: 1969, month: 12, day: 31 }),
  receivedAt: "2030-01-09T09:00:00.000Z"
})

const RECEIVED = LocalDate.make({ year: 2030, month: 1, day: 9 })

const emailIdentifiedReview = DocketLedgerRecord.make({
  attempts: 1,
  outcome: DocketNeedsReview.make({
    candidateDates: [
      DocketCandidateDate.make({ date: LocalDate.make({ year: 2030, month: 4, day: 8 }), source: "reviewer" })
    ],
    conversationId: O.some("AAQkADsynthetic-thread"),
    docket: O.some("0000.00001US01"),
    entry: DocketWrittenEntry.make({
      eventId: "evt-named",
      webLink: O.some("https://outlook.fixture.invalid/calendar/evt-named")
    }),
    flags: [],
    matter: O.some("family 0000.00001 · dockets 0000.00001US01"),
    messageId: "m-named",
    messageLink: O.some("https://outlook.fixture.invalid/mail/m-named"),
    reason: "no-usable-date",
    receivedDate: O.some(RECEIVED),
    sender: O.some("examiner@example.com"),
    subject: O.some("Office action response"),
    title: O.some("Response to office action")
  }),
  processedOn: RECEIVED,
  receivedAt: "2030-01-09T09:00:00.000Z"
})

const questionsIn = (dataDirectory: string) =>
  DocketQuestionPublisherLive.pipe(
    Layer.provideMerge(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory }))),
    Layer.provide(CryptoLayer)
  )

const publishInto = Effect.fnUntraced(function* (upsert: ReviewItemStoreShape["upsert"]) {
  const store = Layer.succeed(
    ReviewItemStore,
    ReviewItemStore.of({ list: Effect.succeed([]), repair: Effect.fnUntraced(function* () {}), upsert })
  )
  const services = yield* Layer.build(
    DocketQuestionPublisherLive.pipe(Layer.provide(store), Layer.provide(CryptoLayer))
  )
  yield* Context.get(services, DocketQuestionPublisher).publish(
    DocketIntakeState.make({ ledger: { "m-review": needsReview } })
  )
})

const lineCount = (text: string) => A.length(A.filter(Str.split(text, "\n"), Str.isNonEmpty))

describe("@beep/practice-service docket review hub questions", () => {
  it.layer(DocketQuestionsLive.pipe(Layer.provideMerge(CryptoLayer)))((it) => {
    it.effect("delivers one ordered batch with legacy identifiers, evidence and calendar writes", () =>
      Effect.gen(function* () {
        const legacy = yield* DocketQuestions
        const failed = DocketLedgerRecord.make({
          ...needsReview,
          outcome: IntakeFailed.make({ messageId: "m-failed", stage: "review" })
        })
        const candidateDates = A.map(DocketCandidateDateSource.literals, (source, index) =>
          DocketCandidateDate.make({ date: LocalDate.make({ year: 2032, month: 2, day: 29 - index }), source })
        )
        const reasons = A.map(DocketNeedsReviewReason.literals, (reason) =>
          DocketLedgerRecord.make({
            ...needsReview,
            outcome: DocketNeedsReview.make({
              messageId: `mail-${reason}`,
              review:
                reason === "flagged-low-confidence"
                  ? O.some(
                      ReviewVerdict.make({
                        finalScore: UnitInterval.make(0.6),
                        maxRounds: 5,
                        rounds: 5,
                        status: "flagged-low-confidence",
                        threshold: UnitInterval.make(0.85)
                      })
                    )
                  : O.none(),
              entry: DocketWrittenEntry.make({ eventId: `event-${reason}` }),
              reason,
              candidateDates: [
                ...candidateDates,
                DocketCandidateDate.make({ date: LocalDate.make({ year: 2032, month: 2, day: 25 }), source: "stated" })
              ],
              flags: DocketEntryFlag.literals
            })
          })
        )
        const records = [emailIdentifiedReview, failed, ...reasons, needsReview]
        const expected = yield* Effect.forEach(records, (record) => legacy.raise(questionInput(record)), {
          concurrency: 1
        })
        const batches = yield* Ref.make<ReadonlyArray<ReadonlyArray<ReviewItem>>>([])
        const store = ReviewItemStore.of({
          list: Effect.succeed([]),
          repair: Effect.fn("test.unexpectedRepair")(() => fixtureDefect("Unexpected repair")),
          upsert: Effect.fn("test.captureBatch")((items) => Ref.update(batches, A.append(items)).pipe(Effect.as([])))
        })
        const services = yield* Layer.build(
          DocketQuestionPublisherLive.pipe(Layer.provide(Layer.succeed(ReviewItemStore, store)))
        )
        const state = DocketIntakeState.make({
          ledger: R.fromIterableBy(records, (record) => record.outcome.messageId)
        })
        yield* Context.get(services, DocketQuestionPublisher).publish(state)
        const actual = yield* Ref.get(batches)
        expect(actual).toHaveLength(1)
        const items = A.getUnsafe(actual, 0)
        expect(items).toHaveLength(reasons.length + 2)
        const batch = yield* encodeItems(items)
        const prior = yield* encodeItems(A.getSomes(expected))
        expect(batch).toStrictEqual(prior)
        const facts = A.flatMap(items, (item) => (item.kind === "question" ? item.facts : []))
        expect(A.filter(facts, ({ text }) => Str.startsWith(text, "The automated review ran"))).toStrictEqual([
          { text: "The automated review ran 5 of 5 rounds.", sourceRefs: [] }
        ])
      })
    )
  })

  it("maps a needs-review record's email, links, matter, docket and dates into the question input", () => {
    const input = questionInput(emailIdentifiedReview)

    assertSome(input.subject, "Office action response")
    assertSome(input.sender, "examiner@example.com")
    assertSome(input.messageLink, "https://outlook.fixture.invalid/mail/m-named")
    assertSome(input.entryLink, "https://outlook.fixture.invalid/calendar/evt-named")
    assertSome(input.matter, "family 0000.00001 · dockets 0000.00001US01")
    assertSome(input.docket, "0000.00001US01")
    assertSome(input.conversationId, "AAQkADsynthetic-thread")
    assertSome(
      O.map(input.receivedDate, (date) => date.toISOString()),
      "2030-01-09"
    )
    expect(A.map(input.candidateDates, ({ date }) => date.toISOString())).toStrictEqual(["2030-04-08"])
    assertSome(input.title, "Response to office action")

    const old = questionInput(needsReview)
    assertNone(old.subject)
    assertNone(old.entryLink)
    assertNone(old.title)
    expect(old.candidateDates).toStrictEqual([])

    const failed = questionInput(
      DocketLedgerRecord.make({
        ...needsReview,
        outcome: IntakeFailed.make({ messageId: "m-failed", stage: "review" })
      })
    )
    expect(failed.outcome._tag).toBe("IntakeFailed")
  })

  it.layer(FilesLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stores a question that names its email, links it, and offers its candidate date",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "review-hub-" })
        const questions = yield* Layer.build(questionsIn(directory))
        const publisher = Context.get(questions, DocketQuestionPublisher)
        const store = Context.get(questions, ReviewItemStore)

        yield* publisher.publish(DocketIntakeState.make({ ledger: { "m-named": emailIdentifiedReview } }))
        const listed = yield* store.list
        const [item] = A.filter(listed, isCurrentReviewItem)

        expect(item?.kind).toBe("question")
        expect(item?.itemId).toBe("docket-intake:no-usable-date:10279ae0aefa9dedba8d513578e1a4db")
        expect(item?.text).toBe(
          'Docket intake found no date it could use in the email "Office action response". What is the deadline?'
        )
        expect(
          A.take(
            A.map(item?.kind === "question" ? item.facts : [], ({ text }) => text),
            4
          )
        ).toStrictEqual([
          'The email is "Office action response" from examiner@example.com, received January 9, 2030.',
          "Open the email in Outlook: https://outlook.fixture.invalid/mail/m-named",
          "Its needs-review calendar entry: https://outlook.fixture.invalid/calendar/evt-named",
          "Matter: family 0000.00001 · dockets 0000.00001US01"
        ])
        const options = item?.kind === "question" ? item.options : []
        expect(A.map(options, ({ optionId }) => optionId)).toStrictEqual([
          "use-2030-04-08",
          "handle-myself",
          "not-a-deadline"
        ])

        assertSome(
          O.flatMap(A.head(options), ({ write }) => O.map(write, ({ dueOn, title }) => [dueOn.toISOString(), title])),
          ["2030-04-08", "Response to office action"]
        )
      })
    )
  })

  it.layer(Layer.merge(PipelineLayer, FilesLayer), { timeout: "10 seconds" })((it) => {
    it.effect(
      "stores one question per needs-review message, and nothing new on the next cycle",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const harness = yield* PipelineHarness
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "review-hub-" })
        yield* Ref.update(harness.state, (state) =>
          DocketIntakeState.make({ ...state, ledger: { ...state.ledger, "m-review": needsReview } })
        )
        const publisher = yield* Layer.build(questionsIn(directory))
        const store = Context.get(publisher, ReviewItemStore)

        const first = yield* pollCycle(fixtureConfig).pipe(Effect.provideContext(publisher))
        const once = yield* fs.readFileString(`${directory}/items.jsonl`)
        yield* pollCycle(fixtureConfig).pipe(Effect.provideContext(publisher))
        const items = yield* store.list

        expect([first.entered, first.needsReview]).toStrictEqual([1, 0])
        expect(A.every(items, isCurrentReviewItem)).toBe(true)
        expect(
          A.map(A.filter(items, isCurrentReviewItem), ({ itemId, kind }) => [
            kind,
            Str.replace(/:[0-9a-f]{32}$/u, "")(itemId)
          ])
        ).toStrictEqual([["question", "docket-intake:agents-disagree"]])
        expect(lineCount(once)).toBe(1)
        const readFileString4 = yield* fs.readFileString(`${directory}/items.jsonl`)
        expect(readFileString4).toBe(once)
      })
    )
  })

  it.layer(CapturedLogsLayer, { timeout: "10 seconds" })((it) => {
    it.effect("logs a translation failure without mail details and retries the same request next cycle", () =>
      Effect.gen(function* () {
        const logs = yield* CapturedLogs
        const attempts = yield* Ref.make(0)
        const port = ReviewSubmission.of({
          submit: Effect.fn("test.translate")(function* (requests) {
            expect(A.map(requests, (request) => request.messageId)).toEqual(["m-review"])
            const attempt = yield* Ref.updateAndGet(attempts, (n) => n + 1)
            if (attempt === 1) return yield* SubmissionFailed.make({ stage: "translate" })
            return SubmissionReceipt.make({ held: [] })
          })
        })
        const services = yield* Layer.build(
          DocketQuestionPublisherFromSubmission.pipe(Layer.provide(Layer.succeed(ReviewSubmission, port)))
        )
        const publisher = Context.get(services, DocketQuestionPublisher)
        const state = DocketIntakeState.make({ ledger: { "m-review": needsReview } })
        yield* publisher.publish(state)
        yield* publisher.publish(state)
        const calls = yield* Ref.get(attempts)
        expect(calls).toBe(2)
        const errors = yield* logs.named("docket intake questions were not raised")
        expect(errors).toStrictEqual([
          { level: "Error", parts: ["docket intake questions were not raised", { stage: "translate" }] }
        ])
      })
    )
    it.effect(
      "logs the questions held behind an unresolved import, and a store that takes none, without failing",
      Effect.fnUntraced(function* () {
        const logs = yield* CapturedLogs
        const heldId = ReviewItemId.make("question:held-1")

        yield* publishInto(() => Effect.succeed([heldId]))
        yield* publishInto(() =>
          Effect.fail(ReviewItemStoreError.make({ operation: "upsert", reason: "items.jsonl cannot be written" }))
        )
        const held = yield* logs.named("docket intake questions held behind unresolved review-item imports")
        const notStored = yield* logs.named("docket intake questions were not stored")

        expect(held).toStrictEqual([
          {
            level: "Warn",
            parts: ["docket intake questions held behind unresolved review-item imports", { held: [heldId] }]
          }
        ])
        expect(notStored).toStrictEqual([
          {
            level: "Error",
            parts: [
              "docket intake questions were not stored",
              { operation: "upsert", reason: "items.jsonl cannot be written" }
            ]
          }
        ])
      })
    )
  })
})
