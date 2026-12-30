import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { QuestionFact } from "../values/QuestionFact.value.ts"
import { QuestionOptions } from "../values/QuestionOptions.value.ts"
import { SourceRef } from "../values/SourceRef.value.ts"

const optionalText = S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))

/** Submit a producer-identified question with its checked facts and offered choices.
 *
 * **Gotchas**
 *
 * The docket and conversation identify context only. The receiving host must
 * check access before showing a question or accepting an answer.
 *
 * **Example** (Decode a question with no document references)
 *
 * ```ts
 * import { SubmitQuestion } from "@beep/review-contract"
 * import * as S from "effect/Schema"
 *
 * const question = S.decodeUnknownSync(SubmitQuestion)({
 *   kind: "question",
 *   itemId: "example:1",
 *   text: "Keep the proposed date?",
 *   sourceRefs: [],
 *   facts: [],
 *   options: [{ optionId: "keep", label: "Keep" }, { optionId: "change", label: "Change" }]
 * })
 * console.log(question.itemId) // example:1
 * ```
 *
 * @category payloads
 */
export const SubmitQuestion = S.Struct({
  kind: S.Literal("question"),
  itemId: S.NonEmptyString,
  text: S.NonEmptyString,
  label: optionalText,
  sourceRefs: S.Array(SourceRef),
  facts: S.Array(QuestionFact),
  options: QuestionOptions,
  docket: optionalText,
  conversationId: optionalText
})
