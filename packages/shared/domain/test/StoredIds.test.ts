import { describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { EntityIdValue } from "@beep/shared-domain/entity/EntityId"
import { CandidateClaimId } from "@beep/shared-domain/identity/Epistemic"
import { CandidateClaimId as CandidateLeaf } from "@beep/shared-domain/identity/Epistemic/CandidateClaimId"
import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { MatterId as MatterLeaf } from "@beep/shared-domain/identity/LawPractice/MatterId"
import { UserId } from "@beep/shared-domain/identity/Shared"
import { UserId as UserLeaf } from "@beep/shared-domain/identity/Shared/UserId"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const recorded = [
  {
    description: "Storage-neutral positive integer used by shared-kernel persisted entity ids.",
    identifier: "@beep/shared-domain/entity/EntityId/EntityIdValue",
    schema: EntityIdValue,
    title: "EntityIdValue"
  },
  {
    description: "Identifier for a candidate claim entity.",
    identifier: "@beep/shared-domain/identity/Epistemic/EpistemicCandidateClaimId",
    schema: CandidateClaimId,
    title: "EpistemicCandidateClaimId"
  },
  {
    description: "Identifier for a law-practice matter entity.",
    identifier: "@beep/law-practice-domain/identity/LawPractice/LawPracticeMatterId",
    schema: MatterId,
    title: "LawPracticeMatterId"
  },
  {
    description: "Identifier for a shared-kernel user entity.",
    identifier: "@beep/shared-domain/identity/Shared/SharedUserId",
    schema: UserId,
    title: "SharedUserId"
  }
]

describe("stored ids keep the values recorded from the EntityId factory codec", () => {
  it("resolves the original deep imports to the same schema objects as the namespaces", () => {
    expect(CandidateLeaf).toBe(CandidateClaimId)
    expect(MatterLeaf).toBe(MatterId)
    expect(UserLeaf).toBe(UserId)
  })

  for (const { description, identifier, schema, title } of recorded) {
    const decode = S.decodeUnknownResult(schema)
    const encode = S.encodeUnknownResult(schema)
    const decodeJson = S.decodeUnknownResult(S.fromJsonString(schema))
    const encodeJson = S.encodeUnknownResult(S.fromJsonString(schema))

    it(`${title} stores an accepted number unchanged`, () => {
      for (const id of [1, 7, 2_147_483_647]) {
        expect(Result.getOrThrow(decode(id))).toBe(id)
        expect(Result.getOrThrow(encode(id))).toBe(id)
        expect(Result.getOrThrow(decodeJson(`${id}`))).toBe(id)
        expect(Result.getOrThrow(encodeJson(id))).toBe(`${id}`)
      }
    })

    it.effect.prop(
      `${title} round-trips every generated id through its JSON text`,
      [schema],
      Effect.fnUntraced(function* ([id]) {
        const text = yield* S.encodeEffect(S.fromJsonString(schema))(id)
        expect(text).toBe(`${id}`)
        const decoded = yield* S.decodeEffect(S.fromJsonString(schema))(text)
        expect(decoded).toBe(id)
      }),
      { arbitrary: fcRuns(10) }
    )

    it(`${title} rejects every other value with the recorded message`, () => {
      const rejected: ReadonlyArray<readonly [value: unknown, message: string]> = [
        [0, "Expected a positive integer"],
        [-1, "Expected a positive integer"],
        [1.5, "Expected an integer"],
        [Number.NaN, "Expected an integer"],
        [2_147_483_648, "Expected a value between 1 and 2147483647"],
        ["1", `Expected ${identifier}`],
        [null, `Expected ${identifier}`]
      ]
      for (const [value, message] of rejected) {
        expect(Result.getOrThrow(Result.flip(decode(value))).message).toBe(message)
        expect(Result.getOrThrow(Result.flip(encode(value))).message).toBe(message)
      }
    })

    it(`${title} keeps its identity string`, () => {
      expect(S.resolveAnnotations(schema)).toMatchObject({ description, identifier, title })
    })
  }
})
