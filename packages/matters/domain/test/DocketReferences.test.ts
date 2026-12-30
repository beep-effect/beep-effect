import { describe, expect, it } from "@effect/vitest"

import { extractDocketReferences } from "@beep/matters-domain"

describe("Docket references", () => {
  it("keeps keyed and bare dockets distinct and sorts each reference once", () => {
    expect(extractDocketReferences("20001us01 11111.20001us01-ca1 20001US01")).toEqual([
      "11111.20001US01-CA1",
      "20001US01"
    ])
  })

  it("leaves application, patent, attorney and incomplete numbers out of sheet queries", () => {
    expect(extractDocketReferences("87/654,321 US 12,345,678 11111.00053 20001 20001US0123")).toEqual([])
  })
})
