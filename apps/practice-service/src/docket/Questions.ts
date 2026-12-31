/**
 * Needs-review questions for the review hub: each needs-review message in the
 * ledger, raised as a question for the attorney and stored where the hub
 * reads it.
 *
 * @packageDocumentation
 */

import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Filter from "effect/Filter"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import type * as Digest from "effect/crypto/Digest"

import { DeadlineReview, QuestionContext, ReviewRequested, ReviewSubmission, submitReviews } from "@beep/intake-domain"
import type { DocketIntakeState, DocketLedgerRecord } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketIntakeOutcome } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { reviewSubmissionLayer } from "@beep/intake-host"
import { ReviewItem } from "@beep/law-practice-domain"
import { DocketQuestionInput } from "@beep/law-practice-use-cases/DocketIntake"
import { ReviewItemStore } from "@beep/law-practice-use-cases/ReviewItemStore"
import {
  QuestionReceipt,
  ReviewSubmission as Receiver,
  SubmissionUnavailable,
  SubmitQuestion
} from "@beep/review-contract"

import { $PracticeServiceId } from "../internal/identity.ts"

const $I = $PracticeServiceId.create("docket/Questions")
const requestFor = (record: DocketLedgerRecord) => {
  const input = questionInput(record)
  return O.map(O.liftPredicate(input.outcome, DocketIntakeOutcome.guards.DocketNeedsReview), (outcome) =>
    ReviewRequested.make({
      messageId: outcome.messageId,
      review: DeadlineReview.make({
        reason: outcome.reason,
        eventId: outcome.entry.eventId,
        candidateDates: input.candidateDates,
        title: input.title,
        context: O.some(
          QuestionContext.make({
            subject: input.subject,
            sender: input.sender,
            receivedDate: input.receivedDate,
            messageLink: input.messageLink,
            entryLink: input.entryLink,
            matter: input.matter,
            docket: input.docket,
            conversationId: input.conversationId,
            flags: outcome.flags,
            review: O.map(outcome.review, ({ rounds, maxRounds }) => ({ rounds, maxRounds }))
          })
        )
      })
    })
  )
}

const encodeQuestions = S.encodeEffect(S.Array(SubmitQuestion))
const decodeItems = S.decodeUnknownEffect(S.Array(ReviewItem))
const receiver = Layer.effect(
  Receiver,
  Effect.gen(function* () {
    const store = yield* ReviewItemStore
    return Receiver.of({
      submit: Effect.fn("DocketIntakeApp.storeQuestions")(
        function* (questions) {
          const encoded = yield* encodeQuestions(questions)
          const items = yield* decodeItems(encoded)
          const held = yield* store.upsert(items)
          return QuestionReceipt.make({ held })
        },
        Effect.tapErrorTag("ReviewItemStoreError", ({ operation, reason }) =>
          Effect.logError("docket intake questions were not stored", { operation, reason })
        ),
        Effect.tapErrorTag("SchemaError", () =>
          Effect.logError("docket intake questions were not stored", { operation: "decode" })
        ),
        Effect.mapError(() => SubmissionUnavailable.make({}))
      )
    })
  })
)

const ledgerSubmission = reviewSubmissionLayer(() => Effect.succeed([])).pipe(Layer.provide(receiver))

/**
 * Publishes the questions of the needs-review messages in the ledger.
 *
 * **Details**
 *
 * `serve` always provides it and `poll` does so only when the review hub's
 * data directory is set; the poll cycle skips the step without a publisher.
 * `publish` never fails: a question that could not be raised or stored is
 * logged and published again next cycle.
 *
 * **Example** (Reference the publisher service)
 *
 * ```ts
 * import { DocketQuestionPublisher } from "@/docket/Questions"
 *
 * console.log(DocketQuestionPublisher.key)
 * ```
 *
 * @category services
 */
export class DocketQuestionPublisher extends Context.Service<
  DocketQuestionPublisher,
  { readonly publish: (state: DocketIntakeState) => Effect.Effect<void> }
>()($I`DocketQuestionPublisher`) {}

/**
 * The question input of one ledger record.
 *
 * **Details**
 *
 * A needs-review record carries what it recorded about the email (subject,
 * sender, day received and Outlook link), its thread, the matter, the docket,
 * the candidate dates and the item's title, which a chosen date writes to the
 * calendar; the link to its needs-review calendar entry comes from the entry
 * itself. A record written before those keys existed carries none of them,
 * and its question says less. Every other outcome is passed on alone: it
 * raises no question.
 *
 * **Example** (Map a record that raises no question)
 *
 * ```ts
 * import { DocketLedgerRecord, NotDocketItem } from "@beep/intake-domain/Docket/values/DocketLedger.value"
 * import { LocalDate } from "@beep/schema/LocalDate"
 * import { questionInput } from "@/docket/Questions"
 *
 * const record = DocketLedgerRecord.make({
 *   attempts: 1,
 *   outcome: NotDocketItem.make({ messageId: "message-1" }),
 *   processedOn: LocalDate.make({ year: 2030, month: 1, day: 9 }),
 *   receivedAt: "2030-01-09T09:00:00.000Z"
 * })
 * console.log(questionInput(record).outcome._tag) // "NotDocketItem"
 * ```
 *
 * @category utilities
 */
export const questionInput = ({ outcome }: DocketLedgerRecord): DocketQuestionInput =>
  O.match(O.liftPredicate(outcome, DocketIntakeOutcome.guards.DocketNeedsReview), {
    onNone: () => DocketQuestionInput.make({ outcome }),
    onSome: (needsReview) =>
      DocketQuestionInput.make({
        outcome,
        candidateDates: needsReview.candidateDates,
        conversationId: needsReview.conversationId,
        docket: needsReview.docket,
        entryLink: O.filter(needsReview.entry.webLink, Str.isNonEmpty),
        matter: needsReview.matter,
        messageLink: needsReview.messageLink,
        receivedDate: needsReview.receivedDate,
        sender: needsReview.sender,
        subject: needsReview.subject,
        title: needsReview.title
      })
  })

/** Publish ledger requests through the supplied Intake submission port.
 *
 * **Example** (Provide a submission layer)
 *
 * ```ts
 * import { DocketQuestionPublisherFromSubmission } from "@/docket/Questions"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(DocketQuestionPublisherFromSubmission)) // true
 * ```
 *
 * @category layers
 */
export const DocketQuestionPublisherFromSubmission = Layer.effect(
  DocketQuestionPublisher,
  Effect.gen(function* () {
    const submission = yield* ReviewSubmission
    return DocketQuestionPublisher.of({
      publish: Effect.fn("DocketIntakeApp.publishQuestions")(
        function* (state: DocketIntakeState) {
          const events = A.filterMap(R.values(state.ledger), Filter.fromPredicateOption(requestFor))
          const { held } = yield* submitReviews(events).pipe(Effect.provideService(ReviewSubmission, submission))
          yield* Effect.logWarning("docket intake questions held behind unresolved review-item imports", {
            held
          }).pipe(Effect.when(Effect.succeed(A.isReadonlyArrayNonEmpty(held))))
        },
        Effect.catch(({ stage }) =>
          stage === "store" ? Effect.void : Effect.logError("docket intake questions were not raised", { stage })
        )
      )
    })
  })
)

/**
 * The publisher over the review hub's item store.
 *
 * **Details**
 *
 * Every cycle raises a question for every needs-review record in the ledger,
 * from {@link questionInput}, and upserts them all. The store writes only
 * questions that changed, and a question's id is stable per message and
 * reason, so repeating a cycle adds nothing. A question whose id is held
 * behind an unresolved legacy review item is not written and is logged as a
 * warning until the item is repaired. A record pruned from the ledger
 * leaves its last stored question as it was.
 *
 * **Gotchas**
 *
 * The item store orders its writes inside one process only through one
 * instance, so in `serve` this layer takes the instance the hub uses.
 *
 * **Example** (Reference the publisher layer)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import { DocketQuestionPublisherLive } from "@/docket/Questions"
 *
 * console.log(Layer.isLayer(DocketQuestionPublisherLive)) // true
 * ```
 *
 * @category layers
 */
export const DocketQuestionPublisherLive: Layer.Layer<DocketQuestionPublisher, never, Digest.Digest | ReviewItemStore> =
  DocketQuestionPublisherFromSubmission.pipe(Layer.provide(ledgerSubmission))
