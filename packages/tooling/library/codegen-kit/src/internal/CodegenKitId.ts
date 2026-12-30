/**
 * Package identity for the codegen-kit package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives codegen-kit identifiers without loading the workspace registry.
 *
 * **Example** (Identify CodegenDriftError)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("codegen-kit").create("CodegenKit.errors")
 * console.log(id.make("CodegenDriftError"))
 * // "@beep/codegen-kit/CodegenKit.errors/CodegenDriftError"
 * ```
 *
 * @category configuration
 */
export const $CodegenKitId = /*#__PURE__*/ $BeepId.create("codegen-kit")
