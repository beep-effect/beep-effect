/**
 * Package identity for the git driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives git identifiers without loading the workspace registry.
 *
 * **Example** (Identify BranchEntry)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("git").create("Git")
 * console.log(id.make("BranchEntry"))
 * // "@beep/git/Git/BranchEntry"
 * ```
 *
 * @category configuration
 */
export const $GitId = /*#__PURE__*/ $BeepId.create("git")
