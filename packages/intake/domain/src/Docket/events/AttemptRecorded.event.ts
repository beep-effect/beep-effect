import { dual } from "effect/Function"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../Docket.state.ts"
import { Attempt } from "../values/Assessment.value.ts"

/** Record an attempt that did not generate a question.
 * @category events
 */
export class Event extends Domain.Event("AttemptRecorded", { messageId: S.NonEmptyString, outcome: Attempt }) {}

/** A failed step leaves the message open to a later attempt.
 * @category events
 */
export const evolve: {
  (event: Event): (state: typeof State.Type) => typeof State.Type
  (state: typeof State.Type, event: Event): typeof State.Type
} = dual(2, (_state: typeof State.Type, { outcome }: Event): typeof State.Type => {
  if (outcome._tag === "IntakeFailed") return { status: "retry" }
  return { status: outcome._tag === "DocketEntered" ? "entered" : "not-docket" }
})
