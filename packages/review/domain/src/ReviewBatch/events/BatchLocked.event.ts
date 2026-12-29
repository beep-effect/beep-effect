import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../ReviewBatch.state.ts"
import { advance } from "../ReviewBatch.state.ts"
import { EpochMillis, Judgment } from "../values/Judgment.value.ts"

/** The closing row repeats the selected judgment and records a separate lock time.
 * @category events
 */
export class Event extends Domain.Event("BatchLocked", {
  judgment: Judgment,
  revision: S.Int.check(S.isGreaterThan(0)),
  lockedAt: EpochMillis
}) {}

/** Preserve the first lock when replay encounters repeated historical locks.
 * @category events
 */
export const evolve: {
  (event: Event): (state: typeof State.Type) => typeof State.Type
  (state: typeof State.Type, event: Event): typeof State.Type
} = dual(2, (state: typeof State.Type, event: Event): typeof State.Type => ({
  ...state,
  revisions: advance(state, { itemId: event.judgment.itemId, revision: event.revision }),
  lockedAt: O.orElse(state.lockedAt, () => O.some(event.lockedAt))
}))
