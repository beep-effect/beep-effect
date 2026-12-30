import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { State, initial } from "./Docket.state.ts"
import * as AssessMessage from "./commands/AssessMessage.command.ts"
import * as AttemptRecorded from "./events/AttemptRecorded.event.ts"
import * as ReviewRequested from "./events/ReviewRequested.event.ts"

/** Serialize attempts on each provider message across retries.
 * @category aggregates
 */
export class Docket extends Domain.Aggregate("Docket", {
  id: S.NonEmptyString,
  state: State,
  initial,
  commands: [AssessMessage.Command],
  keyOf: (command) => command.messageId,
  decide: { AssessMessage: AssessMessage.decide },
  evolve: { AttemptRecorded: AttemptRecorded.evolve, ReviewRequested: ReviewRequested.evolve },
  transitions: {
    NoWritesAfterSettlement: ({ before, events }) =>
      before.status === "unseen" || before.status === "retry" || events.length === 0,
    OnlyFailuresRetry: ({ command, events, after }) =>
      events.length === 0 || (command.outcome._tag === "IntakeFailed") === (after.status === "retry"),
    OnlyProvisionalEntriesRequestReview: ({ command, events, after }) =>
      events.length === 0 || (command.outcome._tag === "DocketNeedsReview") === (after.status === "review-requested"),
    AttemptsLeaveUnseen: ({ after, events }) => events.length === 0 || after.status !== "unseen"
  }
}) {}
