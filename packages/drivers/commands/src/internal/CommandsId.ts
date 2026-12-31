/**
 * Package identity for the commands driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives commands identifiers without loading the workspace registry.
 *
 * **Example** (Identify CommandFailedError)
 *
 * ```ts
 * import { $CommandsId } from "./CommandsId.ts"
 *
 * const id = $CommandsId.create("Run")
 * console.log(id.make("CommandFailedError"))
 * // "@beep/commands/Run/CommandFailedError"
 * ```
 *
 * @category configuration
 */
export const $CommandsId = /*#__PURE__*/ $BeepId.create("commands")
