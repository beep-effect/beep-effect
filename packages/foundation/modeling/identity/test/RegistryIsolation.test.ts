import { expect, it } from "@effect/vitest"
import * as S from "effect/Schema"

import { vi } from "vitest"

import { IRI } from "@beep/identity/Iri"
import { namespace } from "@beep/identity/Registry"
import { TermLocal } from "@beep/identity/Term"

vi.mock("@beep/identity/packages", () => {
  throw new Error("Named identity modules loaded the package composer registry")
})

it("keeps IRI and term identities and vocabulary lookup independent of package registration", () => {
  expect(S.resolveAnnotations(IRI)).toMatchObject({
    identifier: "@beep/identity/Iri/IRI",
    iri: "https://beep-effect.com/ns/identity/Iri/IRI",
    curie: "beep:identity/Iri/IRI"
  })
  expect(S.resolveAnnotations(TermLocal)).toMatchObject({
    identifier: "@beep/identity/Term/TermLocal",
    iri: "https://beep-effect.com/ns/identity/Term/TermLocal",
    curie: "beep:identity/Term/TermLocal"
  })
  expect(namespace("rdfs").iri).toBe("http://www.w3.org/2000/01/rdf-schema#")
})
