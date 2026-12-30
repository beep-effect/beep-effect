import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { DeadlineReview, ReviewRequested, SubmissionFailed, submitReviews } from "@beep/intake-domain"
import { reviewSubmissionLayer } from "@beep/intake-host"
import type { SubmitQuestion } from "@beep/review-contract"
import { QuestionReceipt, ReviewSubmission, SourceRef, SubmissionUnavailable } from "@beep/review-contract"

const source = { boxFileId: "0001", quote: { _tag: "Quote", exact: "Synthetic" } }
const request = Effect.fn("test.request")(function* (messageId: string) {
  const review = yield* S.decodeEffect(DeadlineReview)({
    eventId: "entry",
    reason: "agents-disagree",
    candidateDates: [
      { date: "2028-02-29", source: "stated" },
      { date: "2028-02-29", source: "computed" }
    ],
    context: { flags: [], docket: "0001", conversationId: "thread", review: { rounds: 1, maxRounds: 2 } }
  })
  return ReviewRequested.make({ messageId, review })
})

const deliver = Effect.fn("test.deliver")(function* (
  events: ReadonlyArray<ReviewRequested>,
  sources: Parameters<typeof reviewSubmissionLayer>[0],
  receiver: ReviewSubmission["Service"]
) {
  const services = yield* Layer.build(
    reviewSubmissionLayer(sources).pipe(
      Layer.provide(Layer.succeed(ReviewSubmission, receiver)),
      Layer.provide(Digest.layerWebCrypto)
    )
  )
  return yield* submitReviews(events).pipe(Effect.provide(services))
})

it.effect("keeps document references with the matching message and dated facts only", () =>
  Effect.gen(function* () {
    const events = yield* Effect.forEach(["mail-1", "mail-2"], request, { concurrency: 1 })
    const ref = yield* S.decodeUnknownEffect(SourceRef)(source)
    const receiver = ReviewSubmission.of({
      submit: Effect.fn("test.receive")((questions) =>
        Effect.sync(() => {
          expect(questions).toHaveLength(2)
          const first = A.getUnsafe(questions, 0)
          expect(first).toMatchObject({
            kind: "question",
            docket: O.some("0001"),
            conversationId: O.some("thread"),
            label: O.some("Docket intake"),
            sourceRefs: [ref]
          })
          expect(A.map(first.facts, (f) => f.sourceRefs)).toEqual([[], [ref], [ref], []])
          expect(first.options).toHaveLength(3)
          const second = A.getUnsafe(questions, 1)
          expect(second.itemId).not.toBe(first.itemId)
          expect(second.sourceRefs).toEqual([])
          expect(A.flatMap(second.facts, (f) => f.sourceRefs)).toEqual([])
          return QuestionReceipt.make({ held: [first.itemId] })
        })
      )
    })
    const result = yield* deliver(events, (id) => Effect.succeed(id === "mail-1" ? [ref] : []), receiver)
    expect(result.held).toEqual(["docket-intake:agents-disagree:7351e9b97cd1a7b7da6fa9d1ca1401d1"])
  })
)

it.effect("aborts a batch on lookup failure or unknown source fields and distinguishes an unavailable receiver", () =>
  Effect.gen(function* () {
    const events = yield* Effect.forEach(["mail-1", "mail-2"], request, { concurrency: 1 })
    const called = yield* Ref.make(false)
    const receiver = ReviewSubmission.of({
      submit: Effect.fn("test.unavailable")(function* () {
        yield* Ref.set(called, true)
        return yield* SubmissionUnavailable.make({})
      })
    })
    const lookup = yield* Effect.flip(
      deliver(
        events,
        (id) => (id === "mail-2" ? Effect.fail(SubmissionFailed.make({ stage: "translate" })) : Effect.succeed([])),
        receiver
      )
    )
    expect(lookup.stage).toBe("translate")
    const ref = yield* S.decodeUnknownEffect(SourceRef)(source)
    const unexpected = { ...ref, internalNote: "synthetic" }
    const malformed = yield* Effect.flip(
      deliver(events, (id) => Effect.succeed([id === "mail-2" ? unexpected : ref]), receiver)
    )
    expect(malformed.stage).toBe("translate")
    const afterLookup = yield* Ref.get(called)
    expect(afterLookup).toBe(false)
    const unavailable = yield* Effect.flip(deliver(events, () => Effect.succeed([]), receiver))
    expect(unavailable.stage).toBe("store")
    const afterStore = yield* Ref.get(called)
    expect(afterStore).toBe(true)
  })
)

it.effect("refuses unknown receipt fields and empty held identifiers as translation failures", () =>
  Effect.gen(function* () {
    const event = yield* request("mail-1")
    for (const receipt of [{ held: [], internalNote: "synthetic" }, { held: [""] }]) {
      const receiver = ReviewSubmission.of({
        submit: Effect.fn("test.malformedReceipt")(() => Effect.succeed(receipt))
      })
      const failure = yield* Effect.flip(deliver([event], () => Effect.succeed([]), receiver))
      expect(failure.stage).toBe("translate")
    }
  })
)

it.effect("retries the same ordered batch after an ambiguous store failure", () =>
  Effect.gen(function* () {
    const events = yield* Effect.forEach(["mail-2", "mail-1"], request, { concurrency: 1 })
    const attempts = yield* Ref.make(A.empty<ReadonlyArray<typeof SubmitQuestion.Type>>())
    const receiver = ReviewSubmission.of({
      submit: Effect.fn("test.retry")(function* (questions) {
        const previous = yield* Ref.getAndUpdate(attempts, A.append(questions))
        if (A.isReadonlyArrayEmpty(previous)) return yield* SubmissionUnavailable.make({})
        return QuestionReceipt.make({ held: A.map(questions, (q) => q.itemId) })
      })
    })
    const submit = deliver(events, () => Effect.succeed([]), receiver)
    const failure = yield* Effect.flip(submit)
    expect(failure.stage).toBe("store")
    const receipt = yield* submit
    const batches = yield* Ref.get(attempts)
    expect(batches).toHaveLength(2)
    expect(A.getUnsafe(batches, 1)).toStrictEqual(A.getUnsafe(batches, 0))
    expect(receipt.held).toEqual([
      "docket-intake:agents-disagree:bd1f221089bba629cea9620ef70a97b2",
      "docket-intake:agents-disagree:7351e9b97cd1a7b7da6fa9d1ca1401d1"
    ])
  })
)
