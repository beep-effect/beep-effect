/**
 * Package identity for the github driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives github identifiers without loading the workspace registry.
 *
 * **Example** (Identify AppCredentials)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("github").create("GitHubApp")
 * console.log(id.make("AppCredentials"))
 * // "@beep/github/GitHubApp/AppCredentials"
 * ```
 *
 * @category configuration
 */
export const $GithubId = /*#__PURE__*/ $BeepId.create("github")
