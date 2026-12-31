import { describe, expect, it } from "@effect/vitest"

import { Ec2Fleet } from "@beep/alchemy-github-runners/Ec2Fleet.service"
import { GitHubApiError } from "@beep/alchemy-github-runners/RunnerFleet.errors"
import { $AlchemyGithubRunnersId as leaf } from "@beep/alchemy-github-runners/internal/AlchemyGithubRunnersId"

describe("AlchemyGithubRunnersId leaf", () => {
  it("keeps the published package identifiers", () => {
    expect({
      identifier: leaf.identifier,
      iri: leaf.iri,
      curie: leaf.curie,
      made: leaf.make("Probe"),
      child: leaf.create("RunnerFleet.errors").make("Probe")
    }).toStrictEqual({
      identifier: "@beep/alchemy-github-runners",
      iri: "https://beep-effect.com/ns/alchemy-github-runners",
      curie: "beep:alchemy-github-runners",
      made: "@beep/alchemy-github-runners/Probe",
      child: "@beep/alchemy-github-runners/RunnerFleet.errors/Probe"
    })
  })

  it("keeps the error tags and service keys the package mints", () => {
    expect({ error: GitHubApiError.identifier, service: Ec2Fleet.key }).toStrictEqual({
      error: "@beep/alchemy-github-runners/RunnerFleet.errors/GitHubApiError",
      service: "@beep/alchemy-github-runners/Ec2Fleet.service/Ec2Fleet"
    })
  })
})
