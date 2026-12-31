import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { UserId } from "@beep/shared-domain/identity/Shared"

import { MatterAccess } from "./values/MatterAccess.value.ts"
import type { MatterScope } from "./values/MatterScope.value.ts"
import { GrantedScopes } from "./values/MatterScope.value.ts"

/**
 * Collect the keys a bulk read may use for the principal's staffed matters.
 *
 * **Example** (Deny an unstaffed reader)
 *
 * ```ts
 * import { selectGrantedScopes } from "@beep/matters-domain"
 * import * as HashSet from "effect/HashSet"
 *
 * console.log(HashSet.size(selectGrantedScopes([], HashSet.empty()).scopeRefs)) // 0
 * ```
 *
 * @category rules
 * @since 0.0.0
 */
export const selectGrantedScopes: {
  (matters: HashSet.HashSet<MatterId>): (scopes: ReadonlyArray<MatterScope>) => GrantedScopes
  (scopes: ReadonlyArray<MatterScope>, matters: HashSet.HashSet<MatterId>): GrantedScopes
} = dual(2, (scopes: ReadonlyArray<MatterScope>, matters: HashSet.HashSet<MatterId>): GrantedScopes => {
  const granted = A.filter(scopes, (scope) => HashSet.has(matters, scope.matter))
  return GrantedScopes.make({
    scopeRefs: HashSet.fromIterable(A.flatMap(granted, (scope) => A.fromIterable(scope.scopeRefs))),
    familyKeys: HashSet.fromIterable(A.flatMap(granted, (scope) => A.fromIterable(scope.familyKeys))),
    mailFolders: HashSet.fromIterable(A.flatMap(granted, (scope) => A.fromIterable(scope.mailFolders)))
  })
})

const Binding = S.Tuple([S.String, MatterId])

/** A repeated key can only repeat the same binding within one namespace.
 * @category rules
 */
export const bindsOneMatterPerKey = (bindings: ReadonlyArray<typeof Binding.Type>) => {
  const byKey = HashMap.fromIterable(bindings)
  return A.every(bindings, ([key, matter]) => O.contains(HashMap.get(byKey, key), matter))
}

const Bindings = S.Array(Binding).check(
  S.makeFilter(bindsOneMatterPerKey, {
    message: "A key cannot identify two different matters."
  })
)

/** Describe the validated binding and staffing inputs used for one host lifetime.
 * @category values
 */
export class WallPolicy extends S.Opaque<WallPolicy, { readonly brand: unique symbol }>()(
  S.Struct({
    scopes: Bindings,
    families: Bindings,
    grants: S.Array(S.Struct({ principal: UserId, matters: S.HashSet(MatterId) }))
  })
) {}

/** A scope reference and a client-qualified family spelling use separate indexes.
 * @category values
 */
export const Target = S.TaggedUnion({ Scope: { key: S.String }, Family: { key: S.String } })

/** Resolve a key before checking staffing. A missing principal has no grants.
 * @category rules
 */
export const matterWall = (policy: WallPolicy) => {
  const scopes = HashMap.fromIterable(policy.scopes)
  const families = HashMap.fromIterable(policy.families)
  const staffing = A.reduce(policy.grants, HashMap.empty<UserId, HashSet.HashSet<MatterId>>(), (current, grant) =>
    HashMap.modifyAt(current, grant.principal, (previous) =>
      O.some(O.match(previous, { onNone: () => grant.matters, onSome: HashSet.union(grant.matters) }))
    )
  )
  const staffedOn = (principal: UserId) => O.getOrElse(HashMap.get(staffing, principal), HashSet.empty<MatterId>)
  const authorize = (principal: UserId, target: typeof Target.Type): MatterAccess =>
    O.match(
      Target.match(target, {
        Scope: ({ key }) => HashMap.get(scopes, key),
        Family: ({ key }) => HashMap.get(families, key)
      }),
      {
        onNone: () => MatterAccess.cases.Denied.make({ reason: "unbound-scope" }),
        onSome: (matter) =>
          HashSet.has(staffedOn(principal), matter)
            ? MatterAccess.cases.Granted.make({ matter })
            : MatterAccess.cases.Denied.make({ reason: "not-staffed" })
      }
    )
  return { authorize, staffedOn }
}
