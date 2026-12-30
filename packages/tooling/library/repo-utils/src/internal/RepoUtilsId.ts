/**
 * Package identity for the repo-utils package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-utils identifiers without loading the workspace registry.
 *
 * **Example** (Identify FsUtils)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("repo-utils").create("FsUtils")
 * console.log(id.make("FsUtils"))
 * // "@beep/repo-utils/FsUtils/FsUtils"
 * ```
 *
 * @category configuration
 */
export const $RepoUtilsId = /*#__PURE__*/ $BeepId.create("repo-utils")
