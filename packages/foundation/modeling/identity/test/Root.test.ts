import { describe, expect, it } from "@effect/vitest"

import { $BeepId } from "@beep/identity/Root"
import { $AlchemyGithubRunnersId, $GithubCommandsId, $I, $InfraCiRunnersId, $SchemaId } from "@beep/identity/packages"

describe("@beep/identity/Root", () => {
  it.each([
    ["schema", $SchemaId],
    ["github-commands", $GithubCommandsId],
    ["infra-ci-runners", $InfraCiRunnersId],
    ["alchemy-github-runners", $AlchemyGithubRunnersId]
  ])("keeps the %s registry entry aligned with the standalone root", (slug, entry) => {
    const local = $BeepId.create(slug)
    expect([
      entry.identifier,
      entry.iri,
      entry.curie,
      entry.make("Probe"),
      entry.create("Child").make("Probe")
    ]).toStrictEqual([
      local.identifier,
      local.iri,
      local.curie,
      local.make("Probe"),
      local.create("Child").make("Probe")
    ])
  })

  it("builds the same root composer as the registry's $I", () => {
    expect({
      identifier: $BeepId.identifier,
      iri: $BeepId.iri,
      curie: $BeepId.curie,
      made: $BeepId.make("Probe"),
      child: $BeepId.create("schema").make("Probe"),
      childIri: $BeepId.create("schema").iri
    }).toStrictEqual({
      identifier: $I.identifier,
      iri: $I.iri,
      curie: $I.curie,
      made: $I.make("Probe"),
      child: $I.create("schema").make("Probe"),
      childIri: $I.create("schema").iri
    })
  })
})
