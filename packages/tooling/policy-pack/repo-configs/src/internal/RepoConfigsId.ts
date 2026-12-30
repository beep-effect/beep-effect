/**
 * Private identity for @beep/repo-configs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives repo-configs identifiers without loading the package registry.
 *
 * **Example** (Identify CacheTaskConfiguration)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $RepoConfigsId } from "./RepoConfigsId.ts"
 *
 * const id = $RepoConfigsId.create("cache/Cache.policy")
 * strictEqual(id.make("CacheTaskConfiguration"), "@beep/repo-configs/cache/Cache.policy/CacheTaskConfiguration")
 * ```
 *
 * @category configuration
 */
export const $RepoConfigsId = /*#__PURE__*/ $BeepId.create("repo-configs")
