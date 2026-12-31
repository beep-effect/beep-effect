/**
 * Refusal shared by review and question log writers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as S from "effect/Schema"

import { ReviewItemId } from "@beep/law-practice-domain"

import { $LawPracticeUseCasesId } from "./LawPracticeUseCasesId.ts"

const $I = $LawPracticeUseCasesId.create("internal/ReviewRevisionExhausted.errors")

/**
 * **Example** (Identify the item whose revision limit was reached)
 *
 * ```ts
 * import { ReviewRevisionExhaustedError } from "@beep/law-practice-use-cases/QuestionQueue"
 *
 * const failure = ReviewRevisionExhaustedError.make({ itemId: "question:1" })
 * console.log(failure.itemId) // "question:1"
 * ```
 *
 * @category errors
 */
export class ReviewRevisionExhaustedError extends S.TaggedError<
  ReviewRevisionExhaustedError,
  { readonly brand: unique symbol }
>($I`ReviewRevisionExhaustedError`)(
  "ReviewRevisionExhaustedError",
  { itemId: ReviewItemId },
  $I.annoteError<ReviewRevisionExhaustedError>("ReviewRevisionExhaustedError", {
    title: "Review revision limit reached",
    description: "The next answer, verdict or lock revision exceeds the largest safe integer."
  })
) {}
