import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema"
import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
import { StoredMatterIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * Why a walled path was denied: the scope key binds no matter, or the
 * principal is not staffed on the matter it binds.
 *
 * **Example** (Check a denial reason)
 *
 * ```ts
 * import { MatterDenialReason } from "@beep/matters-domain"
 *
 * console.log(MatterDenialReason.is["not-staffed"]("not-staffed")) // true
 * ```
 *
 * @category models
 */
export const MatterDenialReason = LiteralKit(["unbound-scope", "not-staffed"]).annotate({
  description: "Why the matter wall denied a walled path.",
  ...StoredMatterIdentity.MatterDenialReason
})

/**
 * @category models
 */
export type MatterDenialReason = typeof MatterDenialReason.Type

/**
 * The matter wall's answer: the matter a granted scope key binds, or the
 * reason for a denial.
 *
 * **Example** (Decode a denial)
 *
 * ```ts
 * import { MatterAccess } from "@beep/matters-domain"
 * import * as S from "effect/Schema"
 *
 * const access = S.decodeUnknownSync(MatterAccess)({ _tag: "Denied", reason: "unbound-scope" })
 * console.log(access._tag) // "Denied"
 * ```
 *
 * @category models
 */
export const MatterAccess = S.TaggedUnion({
  Granted: { matter: LawPractice.MatterId },
  Denied: { reason: MatterDenialReason }
}).annotate({
  description: "The matter a granted scope binds, or a denial reason.",
  ...StoredMatterIdentity.MatterAccess
})

/**
 * @category models
 */
export type MatterAccess = typeof MatterAccess.Type
