/**
 * Package identity for the repo-gate-record package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-gate-record identifiers without loading the workspace registry.
 *
 * **Example** (Identify GateName)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("repo-gate-record").create("GatePaths")
 * console.log(id.make("GateName"))
 * // "@beep/repo-gate-record/GatePaths/GateName"
 * ```
 *
 * @category configuration
 */
export const $RepoGateRecordId = /*#__PURE__*/ $BeepId.create("repo-gate-record")
