import { describe, expect } from "@effect/vitest"
import { assertSuccess, assertTrue } from "@effect/vitest/utils"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import {
  ClaimLifecycle as ClaimLifecycleRoot,
  KgAttributionSource,
  PracticeKgEpistemicStatus
} from "@beep/shared-domain"
import * as EntityId from "@beep/shared-domain/entity/EntityId"
import * as ClaimLifecycle from "@beep/shared-domain/values/ClaimLifecycle"
import * as LegacyModel from "@beep/shared-domain/values/ClaimLifecycle/ClaimLifecycle.model"
import * as LegacyIndex from "@beep/shared-domain/values/ClaimLifecycle/index"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const testSchemaDecodesToSelf = <Schema extends S.Codec<unknown>>(name: string, schema: Schema, runs = 25) => {
  const decode = S.decodeUnknownEffect(schema)
  const equivalent = S.toEquivalence(schema)
  const isValue = S.is(schema)
  it.effect.prop(
    name,
    [schema],
    Effect.fnUntraced(function* ([value]) {
      const decoded = yield* decode(value)
      assertTrue(isValue(value) && equivalent(decoded, value))
    }),
    { arbitrary: fcRuns(runs) }
  )
}

describe("shared-domain schema parity", () => {
  it("preserves the stored KgAttributionSource vocabulary and identifier", () => {
    expect(S.resolveAnnotations(KgAttributionSource)).toMatchObject({
      identifier: "@beep/law-practice-domain/values/KgAttributionSource/KgAttributionSource"
    })
    expect(KgAttributionSource.literals).toStrictEqual([
      "filename",
      "restored-name",
      "docket-register",
      "folder-path",
      "text-reference",
      "family-consensus",
      "client-map",
      "official-record",
      "mention-dominance",
      "subject-reference",
      "mention"
    ])
    for (const label of KgAttributionSource.literals) {
      assertSuccess(S.decodeResult(KgAttributionSource)(label), label)
      assertSuccess(S.encodeResult(KgAttributionSource)(label), label)
    }
  })

  it("preserves the stored PracticeKgEpistemicStatus vocabulary and identifier", () => {
    expect(S.resolveAnnotations(PracticeKgEpistemicStatus)).toMatchObject({
      identifier: "@beep/law-practice-domain/values/PracticeKgEpistemicStatus/PracticeKgEpistemicStatus"
    })
    expect(PracticeKgEpistemicStatus.literals).toStrictEqual([
      "derived-from-official-records",
      "candidate-unreviewed",
      "mention-derived",
      "recycled-unverified"
    ])
    for (const label of PracticeKgEpistemicStatus.literals) {
      assertSuccess(S.decodeResult(PracticeKgEpistemicStatus)(label), label)
      assertSuccess(S.encodeResult(PracticeKgEpistemicStatus)(label), label)
    }
  })

  it("distinguishes evidence sources from confidence labels in stored matter rows", () => {
    expect(S.is(KgAttributionSource)("mention-dominance")).toBe(true)
    expect(S.is(PracticeKgEpistemicStatus)("recycled-unverified")).toBe(true)
    expect(S.is(KgAttributionSource)("recycled-unverified")).toBe(false)
    expect(S.is(PracticeKgEpistemicStatus)("mention-dominance")).toBe(false)
  })

  it("preserves claim schema identity across the root and all published subpaths", () => {
    for (const entry of [ClaimLifecycleRoot, LegacyIndex, LegacyModel]) {
      expect(entry.ClaimLifecycle).toBe(ClaimLifecycle.ClaimLifecycle)
      expect(entry.ClaimLifecycleTransition).toBe(ClaimLifecycle.ClaimLifecycleTransition)
    }
    const prefix = "@beep/shared-domain/values/ClaimLifecycle/ClaimLifecycle.model"
    expect(S.resolveAnnotations(ClaimLifecycle.ClaimLifecycle)).toMatchObject({
      identifier: `${prefix}/ClaimLifecycle`
    })
    expect(S.resolveAnnotations(ClaimLifecycle.ClaimLifecycleTransition)).toMatchObject({
      identifier: `${prefix}/ClaimLifecycleTransition`
    })
    expect(ClaimLifecycle.ClaimLifecycle.literals).toStrictEqual([
      "candidate",
      "shape_valid",
      "consistency_checked",
      "admitted"
    ])
  })

  it("keeps literal-kit member guards while adding decode statics", () => {
    assertTrue(ClaimLifecycle.ClaimLifecycle.is.admitted("admitted"))
    assertSuccess(S.decodeResult(ClaimLifecycle.ClaimLifecycle)("candidate"), "candidate")
  })

  describe("round-trips schema-derived values through absorbed invariants", () => {
    testSchemaDecodesToSelf("EntityId.EntityIdValue decodes to self", EntityId.EntityIdValue)
    testSchemaDecodesToSelf("ClaimLifecycle.ClaimLifecycle decodes to self", ClaimLifecycle.ClaimLifecycle)
    testSchemaDecodesToSelf(
      "ClaimLifecycle.ClaimLifecycleTransition decodes to self",
      ClaimLifecycle.ClaimLifecycleTransition
    )
  })

  it("keeps entity-id value statics colocated on the schema", () => {
    assertTrue(S.is(EntityId.EntityIdValue)(EntityId.EntityIdValue.make(1)))
    expect(Result.getOrThrow(S.decodeResult(EntityId.EntityIdValue)(1))).toBe(EntityId.EntityIdValue.make(1))
    S.decodeOption(EntityId.EntityIdValue)(1).pipe(O.isSome, assertTrue)
  })
})
