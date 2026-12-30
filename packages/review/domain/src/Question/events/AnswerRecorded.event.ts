import { dual } from "effect/Function"
import * as Num from "effect/Number"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../Question.state.ts"
import { RecordedAnswer } from "../Question.state.ts"

/** An accepted answer retains the revision allocated for this question.
 * @category events
 */
export class Event extends Domain.Event("AnswerRecorded", RecordedAnswer.fields) {}

/** Later appends win timestamp ties even when imported revisions decrease.
 * @category events
 */
export const evolve: {
  (event: Event): (state: typeof State.Type) => typeof State.Type
  (state: typeof State.Type, event: Event): typeof State.Type
} = dual(2, (state: typeof State.Type, { answer, recordedAt, revision }: Event) => ({
  maximum: Num.max(state.maximum, revision),
  latest: O.exists(state.latest, (prior) => prior.recordedAt > recordedAt)
    ? state.latest
    : O.some(RecordedAnswer.make({ answer, recordedAt, revision }))
}))
