import * as S from "effect/Schema"

import { StoredQuestionIdentity } from "./StoredIdentity.id.ts"

/**
 * **Details**
 *
 * Lowercase kebab-case, such as `keep-date` or `move-to-2026-11-02`. Answer
 * rows name the chosen option by this id.
 *
 * **Example** (Check option ids)
 *
 * ```ts import.meta.vitest name="Check option ids"
 * import { QuestionOptionId } from "@beep/shared-domain"
 * import * as S from "effect/Schema"
 *
 * S.is(QuestionOptionId)("keep-date") // => true
 * S.is(QuestionOptionId)("Keep Date") // => false
 * ```
 *
 * @category models
 */
export const QuestionOptionId = S.NonEmptyString.check(
  S.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, {
    title: "Kebab-case option id",
    description: "Lowercase letters and digits in hyphen-separated words.",
    message: "Expected a lowercase kebab-case option id, for example keep-date."
  })
).annotate({
  description: "Lowercase kebab-case identifier of one answer option, stable within its question.",
  ...StoredQuestionIdentity.QuestionOptionId
})

/**
 * @see {@link QuestionOptionId} for the id format.
 * @category models
 */
export type QuestionOptionId = typeof QuestionOptionId.Type
