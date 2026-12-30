import { expect, it } from "@effect/vitest"
import * as AST from "effect/SchemaAST"

import {
  PracticeKgMatterReferenceHit,
  matchPracticeKgMatterReferences,
  resolveMatterSubject
} from "@beep/matters-domain"

const docket = (client: string) => ({
  familyKey: `${client}.20001`,
  docket: "20001US01",
  docketKey: `${client}.20001US01`,
  applicationNumbers: ["16/000,001"],
  patentNumbers: ["US 12,345,678 B2"]
})
const first = docket("11111")
const second = docket("22222")
const match = matchPracticeKgMatterReferences({
  matters: [second, first],
  dockets: [second, first, first]
})

it("keeps distinct clients and match reasons while removing repeated rows and references", () => {
  expect(match(["20001us01", "20001US01", "11111.20001US01", "11111.20001US01"])).toEqual([
    { familyKey: first.familyKey, matchedOn: "docket" },
    { familyKey: first.familyKey, matchedOn: "docket-key" },
    { familyKey: second.familyKey, matchedOn: "docket" }
  ])
  expect(match(["16/000,001", "16000001", "12,345,678"])).toEqual([
    { familyKey: first.familyKey, matchedOn: "application" },
    { familyKey: first.familyKey, matchedOn: "patent" },
    { familyKey: second.familyKey, matchedOn: "application" },
    { familyKey: second.familyKey, matchedOn: "patent" }
  ])
})

it("allows only a client-qualified fallback and ignores weak or unknown subject evidence", () => {
  expect(match(["11111.20001EP02"])).toEqual([{ familyKey: first.familyKey, matchedOn: "family-key" }])
  expect(match(["11111", "20001", "20001EP02", "33333.20001US01", ""])).toEqual([])
})

it("retains the original reference hit identifier", () => {
  expect(AST.resolveIdentifier(PracticeKgMatterReferenceHit.ast)).toBe(
    "@beep/law-practice-server/PracticeKg.matters/PracticeKgMatterReferenceHit"
  )
})

it("places only one distinct family and separates unknown references from absent ones", () => {
  const resolve = resolveMatterSubject({ matters: [first, second], dockets: [first, second] })
  expect(resolve("Meeting 11111")).toEqual({ _tag: "Unreferenced" })
  expect(resolve("33333.20001US01")).toEqual({ _tag: "Unmatched" })
  expect(resolve("11111.20001US01 and 11111.20001EP02")).toEqual({ _tag: "Unique", familyKey: first.familyKey })
  expect(resolve("11111.20001US01 and 20001US01")).toEqual({ _tag: "Ambiguous" })
})
