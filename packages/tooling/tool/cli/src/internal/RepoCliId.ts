/**
 * Package identity for the repository CLI.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives CLI identifiers without loading the workspace registry.
 *
 * **Example** (Identify GithubIdentityError)
 *
 * ```ts
 * import { $RepoCliId } from "./RepoCliId.ts"
 *
 * const id = $RepoCliId.create("internal/github/GithubIdentity")
 * console.log(id.make("GithubIdentityError"))
 * // "@beep/repo-cli/internal/github/GithubIdentity/GithubIdentityError"
 * ```
 *
 * @category configuration
 */
export const $RepoCliId = /*#__PURE__*/ $BeepId.create("repo-cli")
