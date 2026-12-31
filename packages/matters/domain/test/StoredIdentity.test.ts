import { expect, it } from "@effect/vitest"
import * as S from "effect/Schema"

import {
  GrantedScopes,
  MatterAccess,
  MatterDenialReason,
  PracticeKgMatterReferenceHit,
  PracticeKgPathEvidence
} from "@beep/matters-domain"

const recorded: ReadonlyArray<readonly [S.Top, string]> = [
  [GrantedScopes, "law-practice-use-cases/MatterWall/MatterWall.values/GrantedScopes"],
  [MatterAccess, "law-practice-use-cases/MatterWall/MatterWall.values/MatterAccess"],
  [MatterDenialReason, "law-practice-use-cases/MatterWall/MatterWall.values/MatterDenialReason"],
  [PracticeKgMatterReferenceHit, "law-practice-server/PracticeKg.matters/PracticeKgMatterReferenceHit"],
  [PracticeKgPathEvidence, "law-practice-use-cases/PracticeKg.matter-references/PracticeKgPathEvidence"]
]

for (const [schema, path] of recorded) {
  it(`retains the stored namespace of ${path}`, () => {
    expect(S.resolveAnnotations(schema)).toMatchObject({
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`
    })
  })
}
