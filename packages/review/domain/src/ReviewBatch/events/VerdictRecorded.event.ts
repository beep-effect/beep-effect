import * as DateTime from "effect/DateTime"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../ReviewBatch.state.ts"
import { advance } from "../ReviewBatch.state.ts"
import { Judgment } from "../values/Judgment.value.ts"

/** A numbered verdict accepted for a single item.
 * @category events
 */
export class Event extends Domain.Event("VerdictRecorded", {
  judgment: Judgment,
  revision: S.Int.check(S.isGreaterThan(0))
}) {}

/** Prefer the later append when two judgments have equal timestamps.
 * @category events
 */
export const evolve: {
  (event: Event): (state: typeof State.Type) => typeof State.Type
  (state: typeof State.Type, event: Event): typeof State.Type
} = dual(2, (state: typeof State.Type, event: Event): typeof State.Type => ({
  ...state,
  revisions: advance(state, { itemId: event.judgment.itemId, revision: event.revision }),
  closing: O.exists(state.closing, (current) => DateTime.isGreaterThan(current.recordedAt, event.judgment.recordedAt))
    ? state.closing
    : O.some(event.judgment)
}))
