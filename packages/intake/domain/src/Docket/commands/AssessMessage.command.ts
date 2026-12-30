import { dual } from "effect/Function"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../Docket.state.ts"
import { MessageSettled } from "../MessageSettled.rejection.ts"
import * as AttemptRecorded from "../events/AttemptRecorded.event.ts"
import * as ReviewRequested from "../events/ReviewRequested.event.ts"
import { Assessment } from "../values/Assessment.value.ts"

/** Record the host's completed attempt against its provider message identifier.
 * @category commands
 */
export class Command extends Domain.Command("AssessMessage", {
  input: { messageId: S.NonEmptyString, outcome: Assessment },
  events: [AttemptRecorded.Event, ReviewRequested.Event],
  rejects: [MessageSettled]
}) {}

type Outcome = Array<AttemptRecorded.Event | ReviewRequested.Event> | MessageSettled

/** Only an unresolved message can request review or record a new attempt.
 * @category commands
 */
export const decide: {
  (command: Command): (state: typeof State.Type) => Outcome
  (state: typeof State.Type, command: Command): Outcome
} = dual(2, (state: typeof State.Type, { messageId, outcome }: Command) => {
  if (state.status !== "unseen" && state.status !== "retry") return MessageSettled.make({ messageId })
  if (outcome._tag === "DocketNeedsReview") return [ReviewRequested.Event.make({ messageId, review: outcome.review })]
  return [AttemptRecorded.Event.make({ messageId, outcome })]
})
