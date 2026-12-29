import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as ReviewBatchState from "./ReviewBatch.state.ts"
import * as BatchLocked from "./events/BatchLocked.event.ts"
import type { ReviewBatchEvent } from "./events/ReviewBatchEvent.union.ts"
import * as VerdictRecorded from "./events/VerdictRecorded.event.ts"
import { Judgment } from "./values/Judgment.value.ts"

const sameJudgment = S.toEquivalence(Judgment)
const position = { ordinal: S.Int.check(S.isGreaterThan(0)) }
const Problem = S.TaggedUnion({
  WrongBatch: position,
  EmptyLock: position,
  ChangedJudgment: position,
  WrongLockRevision: position,
  RepeatedLock: position,
  VerdictAfterLock: position
})

type Reconciliation = R.Result<typeof ReviewBatchState.State.Type, typeof Problem.Type>

/**
 * Reconcile a complete sitting before importing its facts.
 *
 * **Details**
 *
 * A judgment can repeat or arrive with a lower revision. A lock must copy
 * the selected judgment at its next revision. An inconsistent prefix stops
 * the import without exposing any partial state.
 *
 * **Gotchas**
 *
 * Ordinals count events within this sitting starting at one. Keep the source
 * offsets separately when splitting interleaved batches.
 *
 * **Example** (Validate an empty sitting)
 *
 * ```ts
 * import { reconcileBatch } from "@beep/review-domain"
 *
 * const empty = reconcileBatch("A", [])
 * ```
 *
 * @category migration
 */
export const reconcileBatch: {
  (events: ReadonlyArray<typeof ReviewBatchEvent.Type>): (batchId: string) => Reconciliation
  (batchId: string, events: ReadonlyArray<typeof ReviewBatchEvent.Type>): Reconciliation
} = dual(
  2,
  (
    batchId: string,
    events: ReadonlyArray<typeof ReviewBatchEvent.Type>
  ): R.Result<typeof ReviewBatchState.State.Type, typeof Problem.Type> => {
    let state = ReviewBatchState.initial
    let ordinal = 0
    for (const event of events) {
      ordinal++
      if (event.judgment.batchId !== batchId) return R.fail(Problem.cases.WrongBatch.make({ ordinal }))
      if (event._tag === "VerdictRecorded") {
        if (O.isSome(state.lockedAt)) return R.fail(Problem.cases.VerdictAfterLock.make({ ordinal }))
        state = VerdictRecorded.evolve(state, event)
        continue
      }
      if (O.isSome(state.lockedAt)) return R.fail(Problem.cases.RepeatedLock.make({ ordinal }))
      if (O.isNone(state.closing)) return R.fail(Problem.cases.EmptyLock.make({ ordinal }))
      if (!sameJudgment(state.closing.value, event.judgment))
        return R.fail(Problem.cases.ChangedJudgment.make({ ordinal }))
      if (event.revision !== ReviewBatchState.nextRevision(state, event.judgment.itemId))
        return R.fail(Problem.cases.WrongLockRevision.make({ ordinal }))
      state = BatchLocked.evolve(state, event)
    }
    return R.succeed(state)
  }
)
