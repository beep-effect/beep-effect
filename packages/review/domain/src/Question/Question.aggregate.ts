import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { State, initial } from "./Question.state.ts"
import * as AnswerQuestion from "./commands/AnswerQuestion.command.ts"
import * as AnswerRecorded from "./events/AnswerRecorded.event.ts"

/** Serialize answers by authorized question identifier.
 * @category aggregates
 */
export class Question extends Domain.Aggregate("Question", {
  id: S.NonEmptyString,
  state: State,
  initial,
  commands: [AnswerQuestion.Command],
  keyOf: (command) => command.question.itemId,
  decide: { AnswerQuestion: AnswerQuestion.decide },
  evolve: { AnswerRecorded: AnswerRecorded.evolve },
  invariants: {
    LatestWithinMaximum: (state) => O.isNone(state.latest) || state.latest.value.revision <= state.maximum
  },
  transitions: { MaximumNeverDecreases: ({ before, after }) => after.maximum >= before.maximum }
}) {}
