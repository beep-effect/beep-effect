/**
 * Package identity for the anthropic driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives anthropic identifiers without loading the workspace registry.
 *
 * **Example** (Identify AnthropicApproximatePrice)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("anthropic").create("Anthropic.config")
 * console.log(id.make("AnthropicApproximatePrice"))
 * // "@beep/anthropic/Anthropic.config/AnthropicApproximatePrice"
 * ```
 *
 * @category configuration
 */
export const $AnthropicId = /*#__PURE__*/ $BeepId.create("anthropic")
