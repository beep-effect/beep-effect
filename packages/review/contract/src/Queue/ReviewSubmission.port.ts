import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import type { SubmitQuestion } from "../Question/SubmitQuestion.payload.ts"

/** The receiving store could not complete the batch. Retry with the original item identifiers.
 *
 * **Example** (Identify a store failure)
 *
 * ```ts
 * import { SubmissionUnavailable } from "@beep/review-contract"
 *
 * console.log(SubmissionUnavailable.make({})._tag) // SubmissionUnavailable
 * ```
 *
 * @category errors
 */
export class SubmissionUnavailable extends S.TaggedError<SubmissionUnavailable, { readonly brand: unique symbol }>()(
  "SubmissionUnavailable",
  {}
) {}

/** Identifiers whose latest stored revision still needs explicit repair.
 *
 * **Example** (Find the item held for repair)
 *
 * ```ts
 * import { QuestionReceipt } from "@beep/review-contract"
 *
 * const receipt = QuestionReceipt.make({ held: ["example:1"] })
 * console.log(receipt.held[0]) // example:1
 * ```
 *
 * @category receipts
 */
export const QuestionReceipt = S.Struct({ held: S.Array(S.NonEmptyString) })

/** Upsert questions in order without granting the producer read or repair access.
 *
 * **Gotchas**
 *
 * A failed store operation may already have appended some revisions. The receiver
 * must skip unchanged items on retry and preserve unresolved imports.
 *
 * **Example** (Handle an empty batch)
 *
 * ```ts
 * import { QuestionReceipt, ReviewSubmission } from "@beep/review-contract"
 * import * as Effect from "effect/Effect"
 *
 * const receiver = ReviewSubmission.of({
 *   submit: () => Effect.succeed(QuestionReceipt.make({ held: [] }))
 * })
 * const receipt = Effect.runSync(receiver.submit([]))
 * console.log(receipt.held.length) // 0
 * ```
 *
 * @category ports
 */
export class ReviewSubmission extends Context.Service<
  ReviewSubmission,
  {
    readonly submit: (
      questions: ReadonlyArray<typeof SubmitQuestion.Type>
    ) => Effect.Effect<typeof QuestionReceipt.Type, SubmissionUnavailable>
  }
>()("@beep/review-contract/Queue/ReviewSubmission.port/ReviewSubmission") {}
