/**
 * Shared domain identity.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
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
