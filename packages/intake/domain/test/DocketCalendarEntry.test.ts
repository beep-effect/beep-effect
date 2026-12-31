import { expect } from "@effect/vitest"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import {
  DocketCalendarEntry,
  DocketEntryFlag,
  DocketEntryKind,
  DocketWrittenEntry,
  EntryFlag
} from "@beep/intake-domain"
import { it } from "@beep/test-runner"

const draft = {
  bodyText: "",
  category: "Docket - unverified",
  date: "2032-02-29",
  key: "docket:fixture",
  kind: "due",
  subject: "Fixture",
  tentative: true
}

const decode = S.decodeUnknownResult(DocketCalendarEntry)

it("retains the local day, idempotency key and tentative status for each entry kind", () => {
  for (const kind of ["due", "reminder", "needs-review", "digest"]) {
    const wire = { ...draft, kind, tentative: kind !== "digest" }
    const entry = Result.getOrThrow(decode(wire))
    expect(Result.getOrThrow(S.encodeResult(DocketCalendarEntry)(entry))).toStrictEqual(wire)
  }
})

it("rejects invalid days, unknown vocabulary and missing calendar keys", () => {
  for (const change of [
    { date: "2031-02-29" },
    { key: "" },
    { subject: "" },
    { category: "custom" },
    { kind: "custom" },
    { tentative: "false" }
  ]) {
    expect(Result.isFailure(decode({ ...draft, ...change }))).toBe(true)
  }
})

it("retains provider event identifiers with and without a link", () => {
  const read = S.decodeUnknownResult(DocketWrittenEntry)
  expect(Result.isFailure(read({ eventId: "" }))).toBe(true)
  for (const wire of [{ eventId: "a" }, { eventId: "b", webLink: "https://fixture.invalid/event" }]) {
    const entry = Result.getOrThrow(read(wire))
    expect(Result.getOrThrow(S.encodeResult(DocketWrittenEntry)(entry))).toStrictEqual(wire)
  }
  expect(DocketWrittenEntry.make({ eventId: "a" })).toEqual(Result.getOrThrow(read({ eventId: "a" })))
})

it("keeps question flags in the recorded order without changing the question schema identity", () => {
  expect(DocketEntryFlag.literals).toEqual(EntryFlag.literals)
  expect(S.resolveAnnotations(EntryFlag)).toBeUndefined()
  expect(DocketEntryFlag.is["junk-folder"]("deleted-folder")).toBe(false)
})

for (const [name, schema] of [
  ["DocketEntryFlag", DocketEntryFlag],
  ["DocketCalendarEntry", DocketCalendarEntry],
  ["DocketWrittenEntry", DocketWrittenEntry],
  ["DocketEntryKind", DocketEntryKind]
] as const) {
  it(`keeps the stored identity of ${name}`, () => {
    const path = `law-practice-use-cases/DocketIntake/DocketIntake.schemas/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({
      title: name,
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`
    })
  })
}
