import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as HashSet from "effect/HashSet"
import * as Order from "effect/Order"
import * as S from "effect/Schema"

import {
  GrantedScopes,
  MatterScope,
  Target,
  WallPolicy,
  openMatterWall,
  selectGrantedScopes
} from "@beep/matters-domain"
import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { UserId } from "@beep/shared-domain/identity/Shared"
import { atRegistration } from "@beep/test-runner/Registration"

const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))

const first = MatterId.make(11)
const second = MatterId.make(22)
const alice = UserId.make(1)
const bob = UserId.make(2)
const third = MatterId.make(33)
const pairs = [[], [first], [second], [first, second]]
const subsets = nightly ? [...pairs, ...A.map(pairs, (pair) => [...pair, third])] : pairs
const choices = nightly ? [undefined, first, second, third] : [undefined, first, second]
const keys = A.map(A.cartesian(choices, choices), ([scope, family], index) => ({ key: `key-${index}`, scope, family }))
const bindings = (namespace: "scope" | "family") =>
  A.flatMap(keys, (row): Array<readonly [string, MatterId]> => {
    const matter = row[namespace]
    return matter === undefined ? [] : [[row.key, matter]]
  })

const grants = (principal: UserId, matters: ReadonlyArray<MatterId>) =>
  A.map(matters, (matter) => ({ principal, matters: HashSet.make(matter) }))

const expected = (matter: MatterId | undefined, staffed: ReadonlyArray<MatterId>) => {
  if (matter === undefined) return { _tag: "Denied", reason: "unbound-scope" }
  return A.contains(staffed, matter) ? { _tag: "Granted", matter } : { _tag: "Denied", reason: "not-staffed" }
}

const keysFor = (matter: MatterId) => ({
  scopeRefs: [`matter:${matter}`],
  familyKeys: [`client${matter}.20001`],
  mailFolders: [{ archive: `archive${matter}`, folderPrefix: "Inbox" }]
})
const decodeScopes = S.decodeEffect(S.Array(MatterScope))(
  A.map([first, second, third], (matter) => ({ matter, ...keysFor(matter) }))
)
const encodeScopes = S.encodeEffect(GrantedScopes)

const checkStaffing = Effect.fnUntraced(function* (bulk: HashSet.HashSet<MatterId>, staffed: ReadonlyArray<MatterId>) {
  expect(HashSet.size(bulk)).toBe(A.length(staffed))
  for (const matter of staffed) expect(HashSet.has(bulk, matter)).toBe(true)
  const scopes = yield* decodeScopes
  const visible = yield* encodeScopes(selectGrantedScopes(scopes, bulk))
  const expectedKeys = A.map(A.sort(staffed, Order.Number), keysFor)
  expect(visible).toEqual({
    scopeRefs: A.flatMap(expectedKeys, (keys) => keys.scopeRefs),
    familyKeys: A.flatMap(expectedKeys, (keys) => keys.familyKeys),
    mailFolders: A.flatMap(expectedKeys, (keys) => keys.mailFolders)
  })
})

it.effect(
  nightly
    ? "checks both namespaces for every pair of three-matter staffing subsets"
    : "checks both namespaces for every pair of two-matter staffing subsets",
  ({ task }) =>
    Effect.gen(function* () {
      let reads = 0
      for (const [left, right] of A.cartesian(subsets, subsets)) {
        const wall = yield* openMatterWall(
          WallPolicy.make({
            scopes: bindings("scope"),
            families: bindings("family"),
            grants: [...grants(alice, left), ...grants(bob, right)]
          })
        )
        for (const { principal, staffed } of [
          { principal: alice, staffed: left },
          { principal: bob, staffed: right }
        ]) {
          yield* checkStaffing(wall.staffedOn(principal), staffed)
          for (const { key, scope, family } of keys) {
            const scoped = yield* wall.authorize({ principal, target: Target.cases.Scope.make({ key }) })
            const related = yield* wall.authorize({ principal, target: Target.cases.Family.make({ key }) })
            expect(scoped).toEqual(expected(scope, staffed))
            expect(related).toEqual(expected(family, staffed))
            reads += 2
          }
        }
      }
      expect(reads).toBe(nightly ? 4096 : 576)
      Object.assign(task.meta, {
        modelSearch: { model: "Authorize", engine: "enumeration", staffingPairs: A.length(subsets) ** 2, reads }
      })
    })
)

it.effect("proves grant union and principal isolation for every two-matter grant triple", ({ task }) =>
  Effect.gen(function* () {
    let policies = 0
    let reads = 0
    for (const [[before, after], other] of A.cartesian(A.cartesian(pairs, pairs), pairs)) {
      const wall = yield* openMatterWall(
        WallPolicy.make({
          scopes: [["same", first]],
          families: [["same", second]],
          grants: [
            { principal: alice, matters: HashSet.fromIterable(before) },
            { principal: bob, matters: HashSet.fromIterable(other) },
            { principal: alice, matters: HashSet.fromIterable(after) }
          ]
        })
      )
      for (const { principal, staffed } of [
        { principal: alice, staffed: A.dedupe([...before, ...after]) },
        { principal: bob, staffed: other }
      ]) {
        yield* checkStaffing(wall.staffedOn(principal), staffed)
        const scope = yield* wall.authorize({ principal, target: Target.cases.Scope.make({ key: "same" }) })
        const family = yield* wall.authorize({ principal, target: Target.cases.Family.make({ key: "same" }) })
        expect(scope).toEqual(expected(first, staffed))
        expect(family).toEqual(expected(second, staffed))
        reads += 2
      }
      policies++
    }
    expect(policies).toBe(64)
    expect(reads).toBe(256)
    Object.assign(task.meta, {
      modelProof: {
        model: "Authorize",
        engine: "finite-table",
        rule: "IsolatedGrantUnion",
        policies,
        reads,
        proved: true
      }
    })
  })
)
