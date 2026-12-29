import { dual } from "effect/Function"
import * as Num from "effect/Number"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import type { Evolve, State } from "../ReviewBatch.state.ts"
import { NumberedJudgment, advance } from "../ReviewBatch.state.ts"

/** A numbered verdict accepted for a single item.
 * @category events
 */
export class Event extends Domain.Event("VerdictRecorded", NumberedJudgment.fields) {}

/** Prefer the later append when two judgments have equal timestamps.
 * @category events
 */
export const evolve: Evolve<Event> = dual(2, (state: typeof State.Type, event: Event): typeof State.Type => ({
  ...state,
  revisions: advance({ revisions: state.revisions, row: event }),
  closing: O.exists(state.closing, (current) => Num.isGreaterThan(current.recordedAt, event.judgment.recordedAt))
    ? state.closing
    : O.some(event.judgment)
}))
