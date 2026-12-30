import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as S from "effect/Schema"

import { Matters, Target, WallPolicy, openMatterWall } from "@beep/matters-domain"
import * as PublicModel from "@beep/matters-domain/Matters.model"
import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { UserId } from "@beep/shared-domain/identity/Shared"

const principal = UserId.make(1)
const other = UserId.make(2)
const first = MatterId.make(11)
const second = MatterId.make(22)
const key = "11111.20001"
const scope = Target.cases.Scope.make({ key })
const family = Target.cases.Family.make({ key })
const grant = (matter: MatterId) => ({ principal, matters: HashSet.make(matter) })

describe("Matter wall", () => {
  it("shares one model and wall across both public entry points without exposing the client", () => {
    expect(PublicModel.Matters).toBe(Matters)
    expect(PublicModel.openMatterWall).toBe(openMatterWall)
    expect(PublicModel).not.toHaveProperty("AccessApi")
  })

  it("rejects conflicting scope and family bindings before the last row can win", () => {
    const conflicts = [
      [key, first],
      [key, second]
    ]
    const accepts = S.is(WallPolicy)
    expect(accepts({ scopes: conflicts, families: [], grants: [] })).toBe(false)
    expect(accepts({ scopes: [], families: conflicts, grants: [] })).toBe(false)
    expect(
      accepts({
        scopes: [
          [key, first],
          [key, first]
        ],
        families: [],
        grants: []
      })
    ).toBe(true)
  })

  it.effect("separates identical scope and family spellings and never infers a grant from a match", () =>
    Effect.gen(function* () {
      const wall = yield* openMatterWall(
        WallPolicy.make({
          scopes: [[key, first]],
          families: [[key, second]],
          grants: [grant(first)]
        })
      )
      const allowed = yield* wall.authorize({ principal, target: scope })
      const denied = yield* wall.authorize({ principal, target: family })
      const unstaffed = yield* wall.authorize({ principal: other, target: scope })
      const missing = yield* wall.authorize({ principal, target: Target.cases.Family.make({ key: "20001" }) })
      expect(allowed).toEqual({ _tag: "Granted", matter: first })
      expect(denied).toEqual({ _tag: "Denied", reason: "not-staffed" })
      expect(unstaffed).toEqual(denied)
      expect(missing).toEqual({ _tag: "Denied", reason: "unbound-scope" })
    })
  )

  it.effect("unions staffing rows within one wall and isolates a second policy", () =>
    Effect.gen(function* () {
      const policy = WallPolicy.make({
        scopes: [[key, first]],
        families: [[key, second]],
        grants: [grant(first), grant(second)]
      })
      const staffed = yield* openMatterWall(policy)
      const empty = yield* openMatterWall(WallPolicy.make({ ...policy, grants: [] }))
      const granted = yield* staffed.authorize({ principal, target: family })
      const denied = yield* empty.authorize({ principal, target: family })
      expect(granted).toEqual({ _tag: "Granted", matter: second })
      expect(denied).toEqual({ _tag: "Denied", reason: "not-staffed" })
      expect(HashSet.size(staffed.staffedOn(principal))).toBe(2)
      expect(HashSet.size(empty.staffedOn(principal))).toBe(0)
    })
  )
})
