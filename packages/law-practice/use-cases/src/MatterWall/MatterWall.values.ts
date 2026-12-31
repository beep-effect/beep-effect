/**
 * Matter wall values: the access answer and the scope keys a principal may read.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { MatterScope } from "@beep/law-practice-domain/values/MatterScope"

import { $LawPracticeUseCasesId } from "../internal/LawPracticeUseCasesId.ts"

const $I = $LawPracticeUseCasesId.create("MatterWall/MatterWall.values")

export { MatterAccess, MatterDenialReason } from "@beep/matters-domain"

/**
 * Every scope key bound to a matter the principal is staffed on: what a bulk
 * read filters by inside its query.
 *
 * **Example** (Grant nothing)
 *
 * ```ts
 * import * as HashSet from "effect/HashSet"
 * import { GrantedScopes } from "@beep/law-practice-use-cases/MatterWall"
 *
 * const none = GrantedScopes.make({
 *   scopeRefs: HashSet.empty(),
 *   familyKeys: HashSet.empty(),
 *   mailFolders: HashSet.empty(),
 * })
 * console.log(HashSet.size(none.scopeRefs)) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GrantedScopes extends S.Opaque<GrantedScopes, { readonly brand: unique symbol }>()(
  S.Struct({
    scopeRefs: MatterScope.fields.scopeRefs,
    familyKeys: MatterScope.fields.familyKeys,
    mailFolders: MatterScope.fields.mailFolders
  }).pipe(
    $I.annoteSchema("GrantedScopes", {
      description: "Every scope key bound to a matter the principal is staffed on."
    })
  )
) {}
