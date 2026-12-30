import { expect, it } from "@effect/vitest"

import { classifyMatterMatches, normalizeMatterReference, storedPatentDigits } from "@beep/matters-domain"

it("preserves a client-qualified family and never uses docket digits as patent numbers", () => {
  expect(normalizeMatterReference(" 11111.20001 ca01 ")).toEqual({
    compact: "11111.20001CA01",
    digits: "",
    family: "20001",
    familyKey: "11111.20001"
  })
  expect(normalizeMatterReference("20001US01")).toEqual({
    compact: "20001US01",
    digits: "",
    family: "20001",
    familyKey: ""
  })
  expect(normalizeMatterReference("11111.00053").digits).toBe("")
})

it("matches filed numbers across formatting without inventing family keys", () => {
  expect(normalizeMatterReference("US 12,345,678 B2")).toEqual({
    compact: "US12,345,678B2",
    digits: "12345678",
    family: "",
    familyKey: ""
  })
  expect(normalizeMatterReference("16/000,001").digits).toBe("16000001")
  expect(storedPatentDigits("US-12,345,678 B2")).toBe("12345678")
  expect(normalizeMatterReference("12345").digits).toBe("")
})

it("classifies visible matters without selecting a winner from ambiguous candidates", () => {
  expect(classifyMatterMatches([])).toBe("none")
  expect(classifyMatterMatches(["11111.20001"])).toBe("unique")
  expect(classifyMatterMatches(["11111.20001", "22222.20001"])).toBe("ambiguous")
})
