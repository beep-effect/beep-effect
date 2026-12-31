import { expect } from "@effect/vitest"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { DocketCandidateDate, TrackedDate } from "@beep/intake-domain"
import { it } from "@beep/test-runner"

const row = { date: "2028-02-29", docket: "0000.00001US01", name: "" }
const decodeTracked = S.decodeUnknownResult(TrackedDate)
const decodeCandidate = S.decodeUnknownResult(DocketCandidateDate)

it("round trips each docket sheet date type without changing the local day", () => {
  for (const dateType of ["due-date", "final-date", "reminder", "other"]) {
    const wire = { ...row, dateType }
    const tracked = Result.getOrThrow(decodeTracked(wire))
    expect(Result.getOrThrow(S.encodeResult(TrackedDate)(tracked))).toEqual(wire)
  }
})

it("retains all five sources of a proposed deadline", () => {
  for (const source of ["stated", "computed", "extractor", "reviewer", "tracked"]) {
    const wire = { date: row.date, source }
    const candidate = Result.getOrThrow(decodeCandidate(wire))
    expect(Result.getOrThrow(S.encodeResult(DocketCandidateDate)(candidate))).toEqual(wire)
  }
})

it("rejects an empty docket, raw sheet labels, unknown sources and malformed days", () => {
  expect(Result.isFailure(decodeTracked({ ...row, docket: "", dateType: "other" }))).toBe(true)
  expect(Result.isFailure(decodeTracked({ ...row, dateType: "Due Date" }))).toBe(true)
  expect(Result.isFailure(decodeCandidate({ date: row.date, source: "other" }))).toBe(true)
  expect(Result.isFailure(decodeCandidate({ date: "unknown", source: "tracked" }))).toBe(true)
})
