import { describe, expect, it } from "@effect/vitest"

import { PlanRefused } from "@beep/infra-ci-runners/PlanCheck"
import { $InfraCiRunnersId as leaf } from "@beep/infra-ci-runners/internal/InfraCiRunnersId"

describe("InfraCiRunnersId leaf", () => {
  it("keeps the published package identifiers", () => {
    expect({
      identifier: leaf.identifier,
      iri: leaf.iri,
      curie: leaf.curie,
      made: leaf.make("Probe"),
      child: leaf.create("Reaper").make("Probe")
    }).toStrictEqual({
      identifier: "@beep/infra-ci-runners",
      iri: "https://beep-effect.com/ns/infra-ci-runners",
      curie: "beep:infra-ci-runners",
      made: "@beep/infra-ci-runners/Probe",
      child: "@beep/infra-ci-runners/Reaper/Probe"
    })
  })

  it("keeps the error tags the package mints", () => {
    expect(PlanRefused.identifier).toBe("@beep/infra-ci-runners/PlanCheck/PlanRefused")
  })
})
