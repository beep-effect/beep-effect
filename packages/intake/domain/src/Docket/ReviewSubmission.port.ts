import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"

import { draftQuestion } from "./QuestionDraft.rules.ts"
import type * as ReviewRequested from "./events/ReviewRequested.event.ts"

/** A held identifier still needs repair in the receiving store.
 * @category receipts
 */
export const SubmissionReceipt = S.Struct({ held: S.Array(S.NonEmptyString) })

/** Identify the failed operation without exposing mail or matter details.
 * @category errors
 */
export class SubmissionFailed extends S.TaggedError<SubmissionFailed, { readonly brand: unique symbol }>()(
  "SubmissionFailed",
  {
    stage: LiteralKit(["translate", "store"])
  }
) {}

const request = ({ messageId, review }: ReviewRequested.Event) => ({ messageId, draft: draftQuestion(review) })

/** Publish one ordered batch. Repeating a batch must preserve question identities.
 * @category ports
 */
export class ReviewSubmission extends Context.Service<
  ReviewSubmission,
  {
    readonly submit: (
      requests: ReadonlyArray<ReturnType<typeof request>>
    ) => Effect.Effect<typeof SubmissionReceipt.Type, SubmissionFailed>
  }
>()("@beep/intake-domain/Docket/ReviewSubmission.port/ReviewSubmission") {}

/** Retry publication from recorded requests without reassessing settled messages.
 * @category operations
 */
export const submitReviews = Effect.fn("Intake.submitReviews")(function* (
  events: ReadonlyArray<ReviewRequested.Event>
) {
  const publisher = yield* ReviewSubmission
  return yield* publisher.submit(A.map(events, request))
})
