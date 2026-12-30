/**
 * Shared domain identity and the stored names inherited from law practice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { IdentityAuthority } from "@beep/identity/Authority"
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives identifiers for shared domain schemas.
 *
 * **Example** (Identify the shared user)
 *
 * ```ts
 * import { $SharedDomainId } from "./identity.ts"
 *
 * console.log($SharedDomainId.create("identity/Shared").make("SharedUserId"))
 * // "@beep/shared-domain/identity/Shared/SharedUserId"
 * ```
 *
 * @category configuration
 */
export const $SharedDomainId = /*#__PURE__*/ $BeepId.create("shared-domain")

const stored = (namespace: string, title: string) => {
  const path = `law-practice-domain/${namespace}/${title}`
  const identifier = `@beep/${path}`
  return {
    schemaId: Symbol.for(identifier),
    identifier,
    iri: `${IdentityAuthority}${path}`,
    curie: `beep:${path}`,
    title
  }
}

/**
 * Original annotations of the four values moved out of law practice.
 *
 * **Example** (Read the stored matter identifier)
 *
 * ```ts
 * import { StoredIdentity } from "./identity.ts"
 *
 * console.log(StoredIdentity.MatterId.identifier)
 * // "@beep/law-practice-domain/identity/LawPractice/LawPracticeMatterId"
 * ```
 *
 * @category constants
 */
export const StoredIdentity = {
  CalendarDate: stored("values/CalendarDate/CalendarDate.model", "CalendarDate"),
  MatterId: stored("identity/LawPractice", "LawPracticeMatterId"),
  KgAttributionSource: stored("values/KgAttributionSource", "KgAttributionSource"),
  PracticeKgEpistemicStatus: stored("values/PracticeKgEpistemicStatus", "PracticeKgEpistemicStatus")
}
