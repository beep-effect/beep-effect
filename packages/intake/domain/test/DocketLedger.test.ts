import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import * as Ledger from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { it } from "@beep/test-runner"

const outcome = { _tag: "IntakeFailed", messageId: "m", stage: "review" }
const record = { attempts: 1, outcome, processedOn: "2030-01-02", receivedAt: "2030-01-02T10:00:00Z" }
const round = {
  agreement: [],
  checks: [{ check: "cited-span-exists", passed: true }],
  entry: { _tag: "ParalegalNotDocketItem", rationale: "No request" },
  findings: [],
  index: 1,
  reading: { isDocketItem: false, notes: "Agreed" },
  score: 1
}

it.effect("resumes an older ledger with historical checks and missing reading defaults", () =>
  Effect.gen(function* () {
    const state = yield* S.decodeUnknownEffect(Ledger.DocketIntakeState)({
      ledger: { m: { ...record, review: { rounds: [round] } } }
    })
    const saved = O.getOrThrow(O.fromNullishOr(state.ledger.m))
    expect(
      Ledger.DocketIntakeOutcome.match({
        IntakeFailed: (failure) => failure.stage,
        DocketEntered: () => "entered",
        NotDocketItem: () => "ignored",
        DocketNeedsReview: () => "pending"
      })(saved.outcome)
    ).toBe("review")
    const first = O.getOrThrow(A.head(O.getOrThrow(saved.review).rounds))
    expect(
      Ledger.ParalegalEntry.match({
        ParalegalNotDocketItem: (entry) => entry.rationale,
        ParalegalDocketEntry: (entry) => entry.title
      })(first.entry)
    ).toBe("No request")
    expect(first.reading.readFromSourceDocument).toBe(false)
    expect(first.extractorResponse).toEqual([])
    expect(O.getOrThrow(A.head(first.checks)).provenance).toBe("docket-check/v1")
    const encoded = yield* S.encodeEffect(Ledger.DocketIntakeState)(state)
    const restored = yield* S.decodeEffect(Ledger.DocketIntakeState)(encoded)
    expect(restored).toEqual(state)
  })
)

it("rejects a saved round numbered zero and an unknown failure stage", () => {
  expect(Result.isFailure(S.decodeUnknownResult(Ledger.ReviewRound)({ ...round, index: 0 }))).toBe(true)
  expect(Result.isFailure(S.decodeUnknownResult(Ledger.IntakeFailed)({ ...outcome, stage: "other" }))).toBe(true)
})

for (const [name, schema] of [
  ["DocketEntered", Ledger.DocketEntered],
  ["DocketIntakeOutcome", Ledger.DocketIntakeOutcome],
  ["DocketIntakeStage", Ledger.DocketIntakeStage],
  ["DocketIntakeState", Ledger.DocketIntakeState],
  ["DocketLedgerRecord", Ledger.DocketLedgerRecord],
  ["DocketNeedsReview", Ledger.DocketNeedsReview],
  ["DocketNeedsReviewReason", Ledger.DocketNeedsReviewReason],
  ["DocketReviewProgress", Ledger.DocketReviewProgress],
  ["IntakeFailed", Ledger.IntakeFailed],
  ["NotDocketItem", Ledger.NotDocketItem],
  ["ParalegalDocketEntry", Ledger.ParalegalDocketEntry],
  ["ParalegalEntry", Ledger.ParalegalEntry],
  ["ParalegalNotDocketItem", Ledger.ParalegalNotDocketItem],
  ["ParalegalRevision", Ledger.ParalegalRevision],
  ["ReviewRound", Ledger.ReviewRound],
  ["SecretaryReview", Ledger.SecretaryReview]
] as const) {
  it(`retains the original ledger identity of ${name}`, () => {
    const identifier = `@beep/law-practice-use-cases/DocketIntake/DocketIntake.schemas/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({ identifier, title: name, schemaId: Symbol.for(identifier) })
  })
}
