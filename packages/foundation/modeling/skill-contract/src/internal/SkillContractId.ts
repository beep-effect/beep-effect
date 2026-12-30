/**
 * Package identity for the skill-contract package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives skill-contract identifiers without loading the workspace registry.
 *
 * **Example** (Identify IsoDateTimeString)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("skill-contract").create("IsoDateTimeString")
 * console.log(id.make("IsoDateTimeString"))
 * // "@beep/skill-contract/IsoDateTimeString/IsoDateTimeString"
 * ```
 *
 * @category configuration
 */
export const $SkillContractId = /*#__PURE__*/ $BeepId.create("skill-contract")
