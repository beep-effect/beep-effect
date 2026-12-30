import * as S from "effect/Schema"

import { $LawPracticeUseCasesId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema"
import * as LawPractice from "@beep/shared-domain/identity/LawPractice"

const $I = $LawPracticeUseCasesId.create("MatterWall/MatterWall.values")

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
export const MatterDenialReason = LiteralKit(["unbound-scope", "not-staffed"]).pipe(
  $I.annoteSchema("MatterDenialReason", { description: "Why the matter wall denied a walled path." })
)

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
}).pipe($I.annoteSchema("MatterAccess", { description: "The matter a granted scope binds, or a denial reason." }))

/**
 * @category models
 */
export type MatterAccess = typeof MatterAccess.Type
