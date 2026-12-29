import { dual } from "effect/Function"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import type { Evolve, State } from "../ReviewBatch.state.ts"
import { NumberedJudgment, advance } from "../ReviewBatch.state.ts"
import { EpochMillis } from "../values/Judgment.value.ts"

/** The closing row repeats the selected judgment and records a separate lock time.
 * @category events
 */
export class Event extends Domain.Event("BatchLocked", {
  ...NumberedJudgment.fields,
  lockedAt: EpochMillis
}) {}

/** Preserve the first lock when replay encounters repeated historical locks.
 * @category events
 */
export const evolve: Evolve<Event> = dual(2, (state: typeof State.Type, event: Event): typeof State.Type => ({
  ...state,
  revisions: advance({ revisions: state.revisions, row: event }),
  lockedAt: O.orElse(state.lockedAt, () => O.some(event.lockedAt))
}))
