/**
 * Package identity for the alchemy-vercel package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives alchemy-vercel identifiers without loading the workspace registry.
 *
 * **Example** (Identify GitProvider)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $AlchemyVercelId } from "./AlchemyVercelId.ts"
 *
 * const id = $AlchemyVercelId.create("Project")
 * strictEqual(
 *   id.make("GitProvider"),
 *   "@beep/alchemy-vercel/Project/GitProvider"
 * )
 * ```
 *
 * @category configuration
 */
export const $AlchemyVercelId = /*#__PURE__*/ $BeepId.create("alchemy-vercel")
