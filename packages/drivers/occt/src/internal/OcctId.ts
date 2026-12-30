/**
 * Package identity for the occt driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives occt identifiers without loading the workspace registry.
 *
 * **Example** (Identify KernelInfo)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("occt").create("Occt.models")
 * console.log(id.make("KernelInfo"))
 * // "@beep/occt/Occt.models/KernelInfo"
 * ```
 *
 * @category configuration
 */
export const $OcctId = /*#__PURE__*/ $BeepId.create("occt")
