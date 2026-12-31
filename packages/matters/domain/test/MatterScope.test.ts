import { describe, expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as HashSet from "effect/HashSet"
import * as S from "effect/Schema"

import { GrantedScopes, selectGrantedScopes } from "@beep/matters-domain"
import {
  LawPrincipalId,
  MailFolderBinding,
  MatterAccessKind,
  MatterGrant,
  MatterScope,
  PracticeKgFamilyKey
} from "@beep/matters-domain/Access/values/MatterScope.value"
import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const decodeKey = S.decodeUnknownEffect(PracticeKgFamilyKey)

const decodeScope = S.decodeUnknownEffect(MatterScope)

describe("MatterScope", () => {
  it.effect("unions only staffed keys and encodes repeated bindings once", () =>
    Effect.gen(function* () {
      const scope = (matter: number, key: string) =>
        decodeScope({
          matter,
          scopeRefs: [`matter:${key}`],
          familyKeys: [`${key}.20001`],
          mailFolders: [{ archive: key, folderPrefix: "Inbox" }]
        })
      const scopes = yield* Effect.all([scope(1, "zeta"), scope(2, "other"), scope(3, "acme"), scope(1, "zeta")], {
        concurrency: 1
      })
      const encode = S.encodeEffect(GrantedScopes)
      const staffed = HashSet.make(LawPractice.MatterId.make(1), LawPractice.MatterId.make(3))
      const visible = yield* encode(selectGrantedScopes(scopes, staffed))
      expect(visible).toEqual({
        scopeRefs: ["matter:acme", "matter:zeta"],
        familyKeys: ["acme.20001", "zeta.20001"],
        mailFolders: [
          { archive: "acme", folderPrefix: "Inbox" },
          { archive: "zeta", folderPrefix: "Inbox" }
        ]
      })
      const denied = yield* encode(selectGrantedScopes(HashSet.empty())(scopes))
      expect(denied).toEqual({
        scopeRefs: [],
        familyKeys: [],
        mailFolders: []
      })
    })
  )

  it.effect("round-trips a family key spelled client.family, splitting at the first dot", () =>
    Effect.gen(function* () {
      const key = yield* decodeKey("acme.US-2024.001")
      expect(key.client).toBe("acme")
      expect(key.family).toBe("US-2024.001")
      const spelled = yield* S.encodeEffect(PracticeKgFamilyKey)(key)
      expect(spelled).toBe("acme.US-2024.001")
    })
  )

  it.effect("refuses a family key with a missing client or family part", () =>
    Effect.gen(function* () {
      for (const spelled of ["acme", ".US-2024-001", "acme.", ""]) {
        const exit = yield* Effect.exit(decodeKey(spelled))
        exit.pipe(Exit.isFailure, assertTrue)
      }
    })
  )

  it.effect("refuses a matter scope that binds no key", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(decodeScope({ matter: 1, scopeRefs: [], familyKeys: [], mailFolders: [] }))
      exit.pipe(Exit.isFailure, assertTrue)
    })
  )

  it.effect("encodes every key set sorted", () =>
    Effect.gen(function* () {
      const scope = yield* decodeScope({
        matter: 1,
        scopeRefs: ["matter:b", "matter:a"],
        familyKeys: ["zeta.F1", "acme.F2"],
        mailFolders: [
          { archive: "b", folderPrefix: "Inbox" },
          { archive: "a", folderPrefix: "Matters/Z" },
          { archive: "a", folderPrefix: "Matters/A" }
        ]
      })
      const encoded = yield* S.encodeEffect(MatterScope)(scope)
      expect(encoded.scopeRefs).toEqual(["matter:a", "matter:b"])
      expect(encoded.familyKeys).toEqual(["acme.F2", "zeta.F1"])
      expect(encoded.mailFolders).toEqual([
        { archive: "a", folderPrefix: "Matters/A" },
        { archive: "a", folderPrefix: "Matters/Z" },
        { archive: "b", folderPrefix: "Inbox" }
      ])
    })
  )

  it.effect("staffs a principal on matters, encoded sorted", () =>
    Effect.gen(function* () {
      const grant = MatterGrant.make({
        principal: LawPrincipalId.make(7),
        matters: HashSet.make(LawPractice.MatterId.make(3), LawPractice.MatterId.make(1))
      })
      const encoded = yield* S.encodeEffect(MatterGrant)(grant)
      expect(encoded.matters).toEqual([1, 3])
    })
  )

  it("binds a mail folder and names the six access kinds", () => {
    const binding = MailFolderBinding.make({ archive: "a", folderPrefix: "Matters/A" })
    expect(binding.folderPrefix).toBe("Matters/A")
    expect(MatterAccessKind.literals).toEqual([
      "source-retrieval",
      "anchor-resolution",
      "graph-query",
      "search",
      "cache-lookup",
      "draft-assembly"
    ])
  })
})

const roundTrips = Effect.fnUntraced(function* <A, I>(schema: S.Codec<A, I>, value: A) {
  const encoded = yield* S.encodeEffect(schema)(value)
  const decoded = yield* S.decodeEffect(schema)(encoded)
  expect(S.toEquivalence(schema)(decoded, value)).toBe(true)
})

describe("MatterScope schema-derived values", () => {
  it.effect.prop(
    "round-trips every generated PracticeKgFamilyKey through its encoding",
    [Arbitrary.schema(PracticeKgFamilyKey)],
    ([value]) => roundTrips(PracticeKgFamilyKey, value),
    { arbitrary: fcRuns(25) }
  )
  it.effect.prop(
    "round-trips every generated MatterGrant through its encoding",
    [Arbitrary.schema(MatterGrant)],
    ([value]) => roundTrips(MatterGrant, value),
    { arbitrary: fcRuns(25) }
  )
  it.effect.prop(
    "round-trips every generated MailFolderBinding through its encoding",
    [Arbitrary.schema(MailFolderBinding)],
    ([value]) => roundTrips(MailFolderBinding, value),
    { arbitrary: fcRuns(25) }
  )
})

for (const [name, schema] of [
  ["LawPrincipalId", LawPrincipalId],
  ["MailFolderBinding", MailFolderBinding],
  ["MatterAccessKind", MatterAccessKind],
  ["MatterGrant", MatterGrant],
  ["MatterScope", MatterScope],
  ["PracticeKgFamilyKey", PracticeKgFamilyKey]
] as const) {
  it(`preserves the stored identity of ${name}`, () => {
    const path = `law-practice-domain/values/MatterScope/MatterScope.model/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`,
      title: name
    })
  })
}
