/**
 * Package identity for the law-practice-server workspace.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives law-practice-server identifiers without loading the workspace registry.
 *
 * **Example** (Identify DocketAgentsOptions)
 *
 * ```ts
 * import { $LawPracticeServerId } from "./LawPracticeServerId.ts"
 *
 * const id = $LawPracticeServerId.create("DocketIntake/DocketIntake.agents")
 * console.log(id.make("DocketAgentsOptions"))
 * // "@beep/law-practice-server/DocketIntake/DocketIntake.agents/DocketAgentsOptions"
 * ```
 *
 * @category configuration
 */
export const $LawPracticeServerId = /*#__PURE__*/ $BeepId.create("law-practice-server")
