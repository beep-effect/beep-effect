import { LiteralKit } from "@beep/schema/LiteralKit"

import { StoredQuestionIdentity } from "./StoredIdentity.id.ts"

/**
 * **Details**
 *
 * - `decided`: the attorney chose an option;
 * - `pending-on-client`: the answer waits on the client until `resurfaceOn`;
 * - `keep-reminding`: no answer yet, keep the question in the daily digest;
 * - `withdrawn`: the question no longer needs an answer.
 *
 * Only a `decided` answer whose option names a write can lead to a write.
 *
 * **Example** (Guard an answer state)
 *
 * ```ts
 * import { AnswerState } from "@beep/shared-domain"
 *
 * console.log(AnswerState.is["pending-on-client"]("pending-on-client")) // true
 * console.log(AnswerState.literals.length) // 4
 * ```
 *
 * @category models
 */
export const AnswerState = LiteralKit(["decided", "pending-on-client", "keep-reminding", "withdrawn"]).annotate({
  description: "Where the attorney left a question: decided, pending on the client, keep reminding, or withdrawn.",
  ...StoredQuestionIdentity.AnswerState
})

/**
 * @see {@link AnswerState} for the literal domain.
 * @category models
 */
export type AnswerState = typeof AnswerState.Type
