import * as S from "effect/Schema"

import { SourceRef } from "./SourceRef.value.ts"

/** Preserve the producer's checked fact and its sources in display order.
 *
 * **Example** (A fact without a document citation)
 *
 * ```ts
 * import { QuestionFact } from "@beep/review-contract"
 *
 * const fact = QuestionFact.make({ text: "No date was supplied.", sourceRefs: [] })
 * ```
 *
 * @category values
 */
export const QuestionFact = S.Struct({ text: S.NonEmptyString, sourceRefs: S.Array(SourceRef) })
