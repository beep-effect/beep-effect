/**
 * Package identity for the infra-github package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives infra-github identifiers without loading the workspace registry.
 *
 * **Example** (Identify BypassActor)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $InfraGithubId } from "./InfraGithubId.ts"
 *
 * const id = $InfraGithubId.create("Config")
 * strictEqual(
 *   id.make("BypassActor"),
 *   "@beep/infra-github/Config/BypassActor"
 * )
 * ```
 *
 * @category configuration
 */
export const $InfraGithubId = /*#__PURE__*/ $BeepId.create("infra-github")
