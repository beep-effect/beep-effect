import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { BatchState } from "../Batch.state.ts"
import { advance } from "../Batch.state.ts"
import { Judgment } from "../values/Judgment.value.ts"

/** The closing row repeats the selected judgment and records a separate lock time.
 * @category events
 */
export class Event extends Domain.Event("BatchClosed", {
  judgment: Judgment,
  revision: S.Int.check(S.isGreaterThan(0)),
  lockedAt: S.DateTimeUtcFromMillis
}) {}

/** Preserve the first lock when replay encounters repeated historical locks.
 * @category events
 */
export const evolve = (state: typeof BatchState.Type, event: Event): typeof BatchState.Type => ({
  ...state,
  revisions: advance(state, { itemId: event.judgment.itemId, revision: event.revision }),
  lockedAt: O.orElse(state.lockedAt, () => O.some(event.lockedAt))
})
