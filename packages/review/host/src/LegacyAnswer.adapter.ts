import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { RecordedAnswer } from "@beep/review-domain/Question/Question.state"

const encodeRecord = S.encodeEffect(RecordedAnswer)
const encodeJson = S.encodeEffect(S.fromJsonString(S.Json))

/** Encode one recorded answer for the existing answer log without its line terminator.
 *
 * **Gotchas**
 *
 * Export committed answers in append order. A current-answer lookup drops
 * superseded rows, including revisions needed to allocate the next one.
 *
 * **Example** (Prepare a committed row)
 *
 * ```ts
 * import type { AnswerRecorded } from "@beep/review-domain"
 * import { encodeLegacyAnswer } from "@beep/review-host"
 *
 * const exportRow = (event: AnswerRecorded) => encodeLegacyAnswer(event)
 * ```
 *
 * @category migration
 */
export const encodeLegacyAnswer = Effect.fn("ReviewHost.encodeLegacyAnswer")(function* (
  row: typeof RecordedAnswer.Type
) {
  const { answer, revision, recordedAt } = yield* encodeRecord(row)
  return yield* encodeJson({ ...answer, revision, recordedAt })
})
