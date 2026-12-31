/**
 * Package identity for the law-practice-domain workspace.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives law-practice-domain identifiers without loading the workspace registry.
 *
 * **Example** (Identify AnswerRow)
 *
 * ```ts
 * import { $LawPracticeDomainId } from "./identity.ts"
 *
 * const id = $LawPracticeDomainId.create("values/AnswerRow/AnswerRow.model")
 * console.log(id.make("AnswerRow"))
 * // "@beep/law-practice-domain/values/AnswerRow/AnswerRow.model/AnswerRow"
 * ```
 *
 * @category configuration
 */
export const $LawPracticeDomainId = /*#__PURE__*/ $BeepId.create("law-practice-domain")
