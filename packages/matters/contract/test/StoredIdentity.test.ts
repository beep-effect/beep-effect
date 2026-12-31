import { expect, it } from "@effect/vitest"
import * as R from "effect/Record"
import * as S from "effect/Schema"

import {
  PracticeKgMatter,
  PracticeKgMatterDocket,
  PracticeKgMatterLookupError,
  PracticeKgMatterLookupRequest,
  PracticeKgMatterLookupResult,
  PracticeKgMatterMatchedOn,
  PracticeKgMatterResolution
} from "@beep/matters-contract"

const recorded = {
  PracticeKgMatter,
  PracticeKgMatterDocket,
  PracticeKgMatterLookupError,
  PracticeKgMatterLookupRequest,
  PracticeKgMatterLookupResult,
  PracticeKgMatterMatchedOn,
  PracticeKgMatterResolution
}

for (const [title, schema] of R.toEntries(recorded)) {
  it(`keeps the original matter lookup identity for ${title}`, () => {
    const path = `law-practice-use-cases/PracticeKg.matter-lookup/${title}`
    expect(S.resolveAnnotations(schema)).toMatchObject({
      title,
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`
    })
  })
}
