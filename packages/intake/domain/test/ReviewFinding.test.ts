import { expect } from "@effect/vitest"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { ReviewField, ReviewFinding, ReviewFindingSeverity, ReviewFindingTrace } from "@beep/intake-domain"
import { it } from "@beep/test-runner"

const finding = { field: "due-date", reason: "The dates differ.", severity: "P1" }
const decode = S.decodeUnknownResult(ReviewFinding)

it("keeps the critic's reason in a finding and strips it from the stored trace", () => {
  const value = Result.getOrThrow(decode(finding))
  expect(Result.getOrThrow(S.encodeResult(ReviewFinding)(value))).toEqual(finding)
  const trace = Result.getOrThrow(S.decodeResult(ReviewFindingTrace)(value))
  expect(Result.getOrThrow(S.encodeResult(ReviewFindingTrace)(trace))).toEqual({ field: "due-date", severity: "P1" })
})

it("rejects an empty explanation, unknown field and unsupported priority", () => {
  for (const change of [{ reason: "" }, { field: "author" }, { severity: "P4" }]) {
    expect(Result.isFailure(decode({ ...finding, ...change }))).toBe(true)
  }
  expect(ReviewField.is["mail-date"]("mail-date")).toBe(true)
  expect(ReviewFindingSeverity.is.P0("P0")).toBe(true)
})

for (const [name, schema] of [
  ["ReviewField", ReviewField],
  ["ReviewFindingSeverity", ReviewFindingSeverity],
  ["ReviewFinding", ReviewFinding],
  ["ReviewFindingTrace", ReviewFindingTrace]
] as const) {
  it(`retains the stored identifier of ${name}`, () => {
    const identifier = `@beep/law-practice-use-cases/DocketIntake/DocketReview.schemas/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({ identifier, title: name, schemaId: Symbol.for(identifier) })
  })
}
