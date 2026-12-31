/**
 * Package identity for the infra-turbo-cache package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives infra-turbo-cache identifiers without loading the workspace registry.
 *
 * **Example** (Identify TeamSlug)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $InfraTurboCacheId } from "./InfraTurboCacheId.ts"
 *
 * const id = $InfraTurboCacheId.create("CachePolicy")
 * strictEqual(
 *   id.make("TeamSlug"),
 *   "@beep/infra-turbo-cache/CachePolicy/TeamSlug"
 * )
 * ```
 *
 * @category configuration
 */
export const $InfraTurboCacheId = /*#__PURE__*/ $BeepId.create("infra-turbo-cache")
