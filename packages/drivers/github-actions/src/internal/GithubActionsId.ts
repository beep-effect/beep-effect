/**
 * Package identity for the github-actions driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives github-actions identifiers without loading the workspace registry.
 *
 * **Example** (Identify ActionEnvironment)
 *
 * ```ts
 * import { $GithubActionsId } from "./GithubActionsId.ts"
 *
 * const id = $GithubActionsId.create("ActionEnvironment")
 * console.log(id.make("ActionEnvironment"))
 * // "@beep/github-actions/ActionEnvironment/ActionEnvironment"
 * ```
 *
 * @category configuration
 */
export const $GithubActionsId = /*#__PURE__*/ $BeepId.create("github-actions")
