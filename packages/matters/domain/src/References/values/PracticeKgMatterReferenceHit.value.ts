import * as S from "effect/Schema"

import { PracticeKgMatterMatchedOn } from "@beep/matters-contract"
import { StoredMatterIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * **Example** (A hit on a docket key)
 *
 * ```ts
 * import { PracticeKgMatterReferenceHit } from "@beep/matters-domain"
 *
 * const hit = PracticeKgMatterReferenceHit.make({ familyKey: "11111.12345", matchedOn: "docket-key" })
 * console.log(hit.matchedOn) // "docket-key"
 * ```
 *
 * @category schemas
 */
export class PracticeKgMatterReferenceHit extends S.Opaque<
  PracticeKgMatterReferenceHit,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    familyKey: S.NonEmptyString,
    matchedOn: PracticeKgMatterMatchedOn
  }).annotate({
    description: "A matter named by one reference found in free text, with the matter field it matched.",
    ...StoredMatterIdentity.PracticeKgMatterReferenceHit
  })
) {}
