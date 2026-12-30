/**
 * Package identity for the repo-workspaces package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-workspaces identifiers without loading the workspace registry.
 *
 * **Example** (Identify CyclicDependencyError)
 *
 * ```ts
 * import { $RepoWorkspacesId } from "./RepoWorkspacesId.ts"
 *
 * const id = $RepoWorkspacesId.create("DependencyGraph")
 * console.log(id.make("CyclicDependencyError"))
 * // "@beep/repo-workspaces/DependencyGraph/CyclicDependencyError"
 * ```
 *
 * @category configuration
 */
export const $RepoWorkspacesId = /*#__PURE__*/ $BeepId.create("repo-workspaces")
