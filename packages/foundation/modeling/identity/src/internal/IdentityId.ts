/**
 * Package identity for modules that must load without the package registry.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "../Root.ts"

/**
 * Composer shared by identity schemas and vocabulary lookups.
 *
 * **Example** (Identify the IRI schema)
 *
 * ```ts
 * import { $IdentityId } from "./IdentityId.ts"
 *
 * console.log($IdentityId.create("Iri").make("IRI"))
 * // "@beep/identity/Iri/IRI"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const $IdentityId = /*#__PURE__*/ $BeepId.create("identity")
