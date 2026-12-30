/**
 * Private identity for @beep/beep-effect-web.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives beep-effect-web identifiers without loading the package registry.
 *
 * **Example** (Identify PublicOrigin)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $BeepEffectWebId } from "./identity.ts"
 *
 * const id = $BeepEffectWebId.create("PublicOrigin")
 * strictEqual(id.make("PublicOrigin"), "@beep/beep-effect-web/PublicOrigin/PublicOrigin")
 * ```
 *
 * @category configuration
 */
export const $BeepEffectWebId = /*#__PURE__*/ $BeepId.create("beep-effect-web")
