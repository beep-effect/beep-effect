/**
 * Private identity for @beep/matters-host.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives matters-host identifiers without loading the package registry.
 *
 * **Example** (Identify MentionRow)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $MattersHostId } from "./identity.ts"
 *
 * const id = $MattersHostId.create("Lookup/DocumentMentions.adapter")
 * strictEqual(id.make("MentionRow"), "@beep/matters-host/Lookup/DocumentMentions.adapter/MentionRow")
 * ```
 *
 * @category configuration
 */
export const $MattersHostId = /*#__PURE__*/ $BeepId.create("matters-host")
