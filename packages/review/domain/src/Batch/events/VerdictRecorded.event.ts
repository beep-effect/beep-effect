import * as DateTime from "effect/DateTime"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { BatchState } from "../Batch.state.ts"
import { advance } from "../Batch.state.ts"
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
export const evolve = (state: typeof BatchState.Type, event: Event): typeof BatchState.Type => ({
  ...state,
  revisions: advance(state, { itemId: event.judgment.itemId, revision: event.revision }),
  closing: O.exists(state.closing, (current) => DateTime.isGreaterThan(current.recordedAt, event.judgment.recordedAt))
    ? state.closing
    : O.some(event.judgment)
})
