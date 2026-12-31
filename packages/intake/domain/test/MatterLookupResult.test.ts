import { expect } from "@effect/vitest"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { MatterAmbiguous, MatterLookupResult, MatterNotFound, MatterSuggested, MatterUnique } from "@beep/intake-domain"
import { it } from "@beep/test-runner"

const decode = S.decodeUnknownResult(MatterLookupResult)
const encode = S.encodeResult(MatterLookupResult)
const familyKey = "0000.0001"
const unique = { familyKey, verified: false }

it("keeps a single unverified match unverified and fills absent reference lists", () => {
  const expected = { _tag: "MatterUnique", ...unique, applications: [], dockets: [], matchedDockets: [], patents: [] }
  expect(Result.getOrThrow(encode(MatterUnique.make(unique)))).toEqual(expected)
  expect(Result.getOrThrow(encode(Result.getOrThrow(decode({ _tag: "MatterUnique", ...unique }))))).toEqual(expected)
})

it("distinguishes ownership, document mentions and a missing match on the wire", () => {
  for (const wire of [
    { _tag: "MatterAmbiguous", familyKeys: [familyKey, "0001.0001"] },
    { _tag: "MatterSuggested", familyKeys: [familyKey] },
    { _tag: "MatterNotFound" }
  ]) {
    expect(Result.getOrThrow(encode(Result.getOrThrow(decode(wire))))).toEqual(wire)
  }
})

it("requires a verified flag and a nonempty family key and rejects an outage as a result", () => {
  expect(Result.isFailure(decode({ _tag: "MatterUnique", familyKey }))).toBe(true)
  expect(Result.isFailure(decode({ _tag: "MatterUnique", familyKey: "", verified: true }))).toBe(true)
  expect(Result.isFailure(decode({ _tag: "MatterUnavailable" }))).toBe(true)
})

const prefix = "@beep/law-practice-use-cases/DocketIntake/DocketIntake.schemas/"
it("preserves the reference field descriptions when applying decoding defaults", () => {
  expect(S.toJsonSchemaDocument(MatterUnique).definitions[`${prefix}MatterUnique`]).toMatchObject({
    properties: {
      applications: { allOf: [{ description: "Application numbers of the matter." }] },
      dockets: { allOf: [{ description: "Docket numbers of the matter." }] },
      patents: { allOf: [{ description: "Patent numbers of the matter." }] }
    }
  })
})

for (const [name, schema] of [
  ["MatterUnique", MatterUnique],
  ["MatterAmbiguous", MatterAmbiguous],
  ["MatterSuggested", MatterSuggested],
  ["MatterNotFound", MatterNotFound],
  ["MatterLookupResult", MatterLookupResult]
] as const) {
  it(`retains the stored identifier of ${name}`, () => {
    expect(S.resolveAnnotations(schema)).toMatchObject({
      identifier: `${prefix}${name}`,
      title: name,
      schemaId: Symbol.for(`${prefix}${name}`)
    })
  })
}

it("dispatches each result through the public tagged union matcher", () => {
  const classify = MatterLookupResult.match({
    MatterUnique: (match) => match.familyKey,
    MatterAmbiguous: () => "ambiguous",
    MatterSuggested: () => "suggested",
    MatterNotFound: () => "missing"
  })
  expect(classify(MatterUnique.make(unique))).toBe(familyKey)
  expect(classify(MatterAmbiguous.make({}))).toBe("ambiguous")
  expect(classify(MatterSuggested.make({}))).toBe("suggested")
  expect(classify(MatterNotFound.make({}))).toBe("missing")
})
