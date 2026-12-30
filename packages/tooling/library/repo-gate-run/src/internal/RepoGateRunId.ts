/**
 * Package identity for the repo-gate-run package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-gate-run identifiers without loading the workspace registry.
 *
 * **Example** (Identify AudienceFlagConflict)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("repo-gate-run").create("GateAudience")
 * console.log(id.make("AudienceFlagConflict"))
 * // "@beep/repo-gate-run/GateAudience/AudienceFlagConflict"
 * ```
 *
 * @category configuration
 */
export const $RepoGateRunId = /*#__PURE__*/ $BeepId.create("repo-gate-run")
