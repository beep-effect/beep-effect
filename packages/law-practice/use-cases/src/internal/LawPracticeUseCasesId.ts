/**
 * Package identity for the law-practice-use-cases workspace.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives law-practice-use-cases identifiers without loading the workspace registry.
 *
 * **Example** (Identify NoticeMailboxError)
 *
 * ```ts
 * import { $LawPracticeUseCasesId } from "./LawPracticeUseCasesId.ts"
 *
 * const id = $LawPracticeUseCasesId.create("DailyNotice/DailyNotice.errors")
 * console.log(id.make("NoticeMailboxError"))
 * // "@beep/law-practice-use-cases/DailyNotice/DailyNotice.errors/NoticeMailboxError"
 * ```
 *
 * @category configuration
 */
export const $LawPracticeUseCasesId = /*#__PURE__*/ $BeepId.create("law-practice-use-cases")
