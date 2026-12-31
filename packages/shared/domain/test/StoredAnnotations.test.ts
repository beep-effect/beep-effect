import { describe, expect } from "@effect/vitest"
import * as S from "effect/Schema"

import { CalendarDate, KgAttributionSource, PracticeKgEpistemicStatus } from "@beep/shared-domain"
import { EntityIdValue } from "@beep/shared-domain/entity/EntityId"
import { CandidateClaimId } from "@beep/shared-domain/identity/Epistemic"
import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { UserId } from "@beep/shared-domain/identity/Shared"
import { ClaimLifecycle, ClaimLifecycleTransition } from "@beep/shared-domain/values/ClaimLifecycle/index"
import { it } from "@beep/test-runner"

const stored: ReadonlyArray<readonly [S.Top, string, string]> = [
  [CalendarDate, "law-practice-domain/values/CalendarDate/CalendarDate.model", "CalendarDate"],
  [MatterId, "law-practice-domain/identity/LawPractice", "LawPracticeMatterId"],
  [KgAttributionSource, "law-practice-domain/values/KgAttributionSource", "KgAttributionSource"],
  [PracticeKgEpistemicStatus, "law-practice-domain/values/PracticeKgEpistemicStatus", "PracticeKgEpistemicStatus"],
  [EntityIdValue, "shared-domain/entity/EntityId", "EntityIdValue"],
  [CandidateClaimId, "shared-domain/identity/Epistemic", "EpistemicCandidateClaimId"],
  [UserId, "shared-domain/identity/Shared", "SharedUserId"],
  [ClaimLifecycle, "shared-domain/values/ClaimLifecycle/ClaimLifecycle.model", "ClaimLifecycle"],
  [ClaimLifecycleTransition, "shared-domain/values/ClaimLifecycle/ClaimLifecycle.model", "ClaimLifecycleTransition"]
]

describe("stored schema annotations", () => {
  for (const [schema, namespace, title] of stored) {
    it(`preserves the identity and authority of ${title}`, () => {
      const path = `${namespace}/${title}`
      const identifier = `@beep/${path}`
      expect(S.resolveAnnotations(schema)).toMatchObject({
        identifier,
        title,
        schemaId: Symbol.for(identifier),
        iri: `https://beep-effect.com/ns/${path}`,
        curie: `beep:${path}`
      })
    })
  }
})
