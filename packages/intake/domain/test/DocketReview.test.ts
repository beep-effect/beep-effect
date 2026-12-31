import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import {
  DeterministicCheckResult,
  DocketReviewConfig,
  ReviewMaxRounds,
  StoredDeterministicCheck
} from "@beep/intake-domain"
import { it } from "@beep/test-runner"

it.effect("refuses to write a check back in the docket-check/v1 form", () =>
  Effect.gen(function* () {
    const [, fromV1] = StoredDeterministicCheck.members
    const historical = yield* S.decodeEffect(fromV1)({ check: "cited-span-exists", passed: true })
    expect(historical.provenance).toBe("docket-check/v1")
    const refusal = yield* Effect.flip(S.encodeEffect(fromV1)(historical))
    expect(refusal.message).toContain("docket-check/v1 is read only")
  })
)

it.effect("retains a critic's field and historical failure when writing the current format", () =>
  Effect.gen(function* () {
    const check = yield* S.decodeEffect(StoredDeterministicCheck)({
      check: "cited-span-exists",
      field: "title",
      side: "critic",
      passed: false
    })
    expect(check.field).toEqual(O.some("title"))
    const encoded = yield* S.encodeEffect(StoredDeterministicCheck)(check)
    expect(encoded).toEqual({
      check: "cited-span-exists",
      field: "title",
      side: "critic",
      provenance: "docket-check/v1",
      result: { _tag: "Failed" }
    })
  })
)

it.effect("keeps missing document text distinct from failure and defaults to a current extractor check", () =>
  Effect.gen(function* () {
    const check = yield* S.decodeEffect(StoredDeterministicCheck)({
      check: "cited-span-exists",
      result: { _tag: "Unknown", reason: "document-text-unavailable" }
    })
    expect(check.side).toBe("extractor")
    expect(check.provenance).toBe("current")
    expect(check.field).toEqual(O.none())
    expect(
      DeterministicCheckResult.match(check.result, {
        Passed: () => "passed",
        Failed: () => "failed",
        Unknown: (row) => row.reason
      })
    ).toBe("document-text-unavailable")
  })
)

it("limits the number of review rounds", () => {
  const valid = S.is(ReviewMaxRounds)
  expect(valid(DocketReviewConfig.make({}).maxRounds)).toBe(true)
  expect(valid(1)).toBe(true)
  expect(valid(10)).toBe(true)
  expect(valid(0)).toBe(false)
  expect(valid(11)).toBe(false)
})
