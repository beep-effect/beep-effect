import { expect, it } from "@effect/vitest"
import * as S from "effect/Schema"

import { KgEdgePredicate, KgNodeKind, PracticeKgProvenanceKind } from "@beep/matters-domain"

it("keeps the seven stored node kinds separate from synthetic tool bundles", () => {
  expect(KgNodeKind.literals).toEqual([
    "client",
    "docket_family",
    "docket",
    "application",
    "patent",
    "document",
    "email_archive"
  ])
  expect(S.is(KgNodeKind)("bundle")).toBe(false)
  expect(KgNodeKind.is.application("application")).toBe(true)
})

it("distinguishes a mention from a docket filing in the stored edge vocabulary", () => {
  expect(KgEdgePredicate.literals).toEqual([
    "has_docket_family",
    "has_docket",
    "files_as",
    "granted_as",
    "has_document",
    "family_document",
    "archived_in",
    "continuation_of",
    "mentioned_in_family"
  ])
  expect(KgEdgePredicate.is.files_as(KgEdgePredicate.Enum.mentioned_in_family)).toBe(false)
  expect(S.is(KgEdgePredicate)("cited_by")).toBe(false)
})

it("keeps bundle manifests outside the stored provenance vocabulary", () => {
  expect(PracticeKgProvenanceKind.literals).toEqual([
    "catalog-digest",
    "uspto-anchor",
    "organize-row",
    "extract-operation"
  ])
  expect(S.is(PracticeKgProvenanceKind)("bundle-manifest")).toBe(false)
})

for (const [name, schema] of [
  ["KgNodeKind", KgNodeKind],
  ["KgEdgePredicate", KgEdgePredicate],
  ["PracticeKgProvenanceKind", PracticeKgProvenanceKind]
] as const) {
  it(`preserves the stored ${name} identity`, () => {
    const path = `law-practice-domain/values/${name}/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`,
      title: name
    })
  })
}
