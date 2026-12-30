import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import {
  DeadlineReview,
  ReviewRequested,
  ReviewSubmission,
  SubmissionFailed,
  SubmissionReceipt,
  submitReviews
} from "@beep/intake-domain"

const entry = { reason: "processing-failed", eventId: "entry", candidateDates: [] }
const context = {
  flags: ["matter-lookup-failed", "dates-differ"],
  subject: "Synthetic",
  sender: "sender@example.test",
  receivedDate: "2028-02-29",
  messageLink: "message",
  entryLink: "calendar",
  matter: "Ambiguous",
  docket: "0001",
  conversationId: "thread",
  review: { rounds: 2, maxRounds: 3 }
}
const Requests = S.Array(ReviewRequested)
const decode = S.decodeUnknownEffect(DeadlineReview)

it.effect("keeps the complete context and order across retries and returns held identifiers", () =>
  Effect.gen(function* () {
    const rich = yield* decode({ ...entry, context })
    const old = yield* decode(entry)
    const events = [
      ReviewRequested.make({ messageId: "mail-1", review: rich }),
      ReviewRequested.make({ messageId: "mail-2", review: old })
    ]
    const batch = yield* S.encodeEffect(Requests)(events)
    const restored = yield* S.decodeEffect(Requests)(batch)
    const receipt = SubmissionReceipt.make({ held: ["held-id"] })
    const publisher = ReviewSubmission.of({
      submit: Effect.fn("ReviewSubmission.submit")((requests) =>
        Effect.sync(() => {
          expect(A.map(requests, (row) => row.messageId)).toEqual(["mail-1", "mail-2"])
          expect(A.map(requests, (row) => row.draft.context)).toEqual([rich.context, O.none()])
          expect(A.getUnsafe(requests, 0).draft.eventId).toBe("entry")
          expect(A.getUnsafe(requests, 0).draft.changes).toEqual([])
          return receipt
        })
      )
    })
    expect(batch[0]).toMatchObject({ review: { context } })
    for (const pending of [events, restored]) {
      const result = yield* submitReviews(pending).pipe(Effect.provideService(ReviewSubmission, publisher))
      expect(result).toEqual(receipt)
    }
  })
)

it.effect("exposes translation and storage failures without copying private fields", () =>
  Effect.gen(function* () {
    const review = yield* decode({ ...entry, context })
    const event = ReviewRequested.make({ messageId: "private-id", review })
    for (const stage of SubmissionFailed.fields.stage.literals) {
      const publisher = ReviewSubmission.of({
        submit: Effect.fn("ReviewSubmission.submit")(() => Effect.fail(SubmissionFailed.make({ stage })))
      })
      const error = yield* submitReviews([event]).pipe(Effect.provideService(ReviewSubmission, publisher), Effect.flip)
      expect(error.stage).toBe(stage)
      const encoded = yield* S.encodeEffect(SubmissionFailed)(error)
      expect(encoded).toEqual({ _tag: "SubmissionFailed", stage })
    }
  })
)
