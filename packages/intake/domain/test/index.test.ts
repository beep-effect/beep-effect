import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { DeadlineReview, draftQuestion } from "@beep/intake-domain"

const decode = S.decodeUnknownEffect(DeadlineReview)
const missing = { reason: "no-usable-date", eventId: "entry-1", candidateDates: [] }
const stated = { date: "2028-02-29", source: "stated" }

it.effect("keeps the evidence in date order and proposes one change per day up to three", () =>
  Effect.gen(function* () {
    const review = yield* decode({
      ...missing,
      reason: "agents-disagree",
      candidateDates: [
        { date: "2028-03-03", source: "computed" },
        stated,
        { date: "2028-03-02", source: "extractor" },
        { ...stated, source: "tracked" },
        { date: "2028-03-01", source: "reviewer" }
      ]
    })
    const draft = draftQuestion(review)
    expect(A.map(draft.evidence, (candidate) => candidate.source)).toEqual([
      "stated",
      "tracked",
      "reviewer",
      "extractor",
      "computed"
    ])
    expect(A.map(draft.changes, (change) => change.date.toISOString())).toEqual([
      "2028-02-29",
      "2028-03-01",
      "2028-03-02"
    ])
    expect(draft.changes[0]).toMatchObject({ source: "stated", title: "Docket deadline", eventId: "entry-1" })
    expect(draft.alternatives).toEqual(["handle-manually", "not-a-deadline"])
  })
)

it.effect("retains the supplied title and lets a reviewer acknowledge a missed deadline", () =>
  Effect.gen(function* () {
    const review = yield* decode({ ...missing, reason: "due-date-past", title: "Response", candidateDates: [stated] })
    const draft = draftQuestion(review)
    expect(draft.changes).toMatchObject([{ title: "Response", eventId: "entry-1" }])
    expect(draft.alternatives).toEqual(["handle-manually", "already-handled"])
  })
)

it.effect("offers only non-writing decisions without candidates", () =>
  Effect.gen(function* () {
    const review = yield* decode(missing)
    const draft = draftQuestion(review)
    expect(draft.changes).toEqual([])
    expect(draft.alternatives).toEqual(["handle-manually", "not-a-deadline"])
  })
)

it.effect("rejects invalid dates, unknown sources and unknown reasons", () =>
  Effect.gen(function* () {
    yield* Effect.flip(decode({ ...missing, candidateDates: [{ ...stated, date: "2027-02-29" }] }))
    yield* Effect.flip(decode({ ...missing, candidateDates: [{ ...stated, source: "unknown" }] }))
    yield* Effect.flip(decode({ ...missing, reason: "unknown" }))
  })
)
