import { describe, expect, it } from "@effect/vitest"

import { extractPracticeKgPathEvidence, extractPracticeKgReferences, matterLookupForms } from "@beep/matters-domain"

describe("Matter references", () => {
  it("infers a family from the client folder only without an explicit key", () => {
    const evidence = extractPracticeKgPathEvidence("Clients/Example 11111/20001US01/Filing.pdf")
    expect(evidence.familyKeys).toEqual(["11111.20001"])
  })

  it("keeps a conflicting citation separate from the folder docket", () => {
    const path = "Clients/Example 11111/20001US01 - 11111.00053/see 22222.20003WO01 - 22222.00001.pdf"
    expect(extractPracticeKgPathEvidence(path)).toEqual({
      attorneyMatterNumbers: ["11111.00053", "22222.00001"],
      clientNumber: "11111",
      dockets: ["20001US01"],
      familyKeys: ["22222.20003"]
    })
  })

  it("retains both explicit keys when a file cites another family", () => {
    const evidence = extractPracticeKgPathEvidence("Files\\33333.20002EP01\\see 22222.20003WO01.pdf")
    expect(evidence.clientNumber).toBeNull()
    expect(evidence.familyKeys).toEqual(["22222.20003", "33333.20002"])
  })

  it("reads a keyed file name when folders lack a docket", () => {
    const evidence = extractPracticeKgPathEvidence("Clients/Example 11111/Misc/22222.20003WO01.pdf")
    expect(evidence.familyKeys).toEqual(["22222.20003"])
    expect(extractPracticeKgPathEvidence("Misc/20003WO01.pdf").familyKeys).toEqual([])
  })

  it("keeps distinct filing references without turning attorney numbers into candidates", () => {
    expect(extractPracticeKgReferences("11111.00053 20001us01 20001US01 US 12,345,678 87/654,321")).toEqual([
      "20001US01",
      "87/654,321",
      "US 12,345,678"
    ])
  })
})

describe("Matter lookup forms", () => {
  it("drops blanks and attorney numbers while retaining an opaque lookup once", () => {
    expect(matterLookupForms([" ", "0000.01234", " Agent-Key ", "Agent-Key"])).toEqual(["Agent-Key"])
  })

  it("uses extracted forms before fallback and preserves the first occurrence across references", () => {
    expect(matterLookupForms(["FA-77 / 0000.00001wo01-ca1", "0000.00001US01", "0000.00001WO01-CA1"])).toEqual([
      "0000.00001WO01-CA1",
      "0000.00001US01"
    ])
  })
})
