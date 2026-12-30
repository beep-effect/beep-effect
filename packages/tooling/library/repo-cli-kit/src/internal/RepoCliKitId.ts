/**
 * Package identity for the repo-cli-kit package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-cli-kit identifiers without loading the workspace registry.
 *
 * **Example** (Identify CheckoutFacts)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("repo-cli-kit").create("CheckoutSubject")
 * console.log(id.make("CheckoutFacts"))
 * // "@beep/repo-cli-kit/CheckoutSubject/CheckoutFacts"
 * ```
 *
 * @category configuration
 */
export const $RepoCliKitId = /*#__PURE__*/ $BeepId.create("repo-cli-kit")
