import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as ReviewBatchState from "./ReviewBatch.state.ts"
import * as BatchLocked from "./events/BatchLocked.event.ts"
import { ReviewBatchEvent } from "./events/ReviewBatchEvent.union.ts"
import * as VerdictRecorded from "./events/VerdictRecorded.event.ts"
import { BatchId, Judgment } from "./values/Judgment.value.ts"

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

const reconcileLock = (
  state: typeof ReviewBatchState.State.Type,
  event: BatchLocked.Event,
  ordinal: number
): Reconciliation => {
  if (O.isSome(state.lockedAt)) return R.fail(Problem.cases.RepeatedLock.make({ ordinal }))
  if (O.isNone(state.closing)) return R.fail(Problem.cases.EmptyLock.make({ ordinal }))
  if (!sameJudgment(state.closing.value, event.judgment)) return R.fail(Problem.cases.ChangedJudgment.make({ ordinal }))
  if (
    !O.contains(
      ReviewBatchState.nextRevision({ revisions: state.revisions, itemId: event.judgment.itemId }),
      event.revision
    )
  )
    return R.fail(Problem.cases.WrongLockRevision.make({ ordinal }))
  return R.succeed(BatchLocked.evolve(state, event))
}

const reconcileEvent = (
  batchId: string,
  state: typeof ReviewBatchState.State.Type,
  event: typeof ReviewBatchEvent.Type,
  ordinal: number
): Reconciliation => {
  if (event.judgment.batchId !== batchId) return R.fail(Problem.cases.WrongBatch.make({ ordinal }))
  if (event._tag === "BatchLocked") return reconcileLock(state, event, ordinal)
  if (O.isSome(state.lockedAt)) return R.fail(Problem.cases.VerdictAfterLock.make({ ordinal }))
  return R.succeed(VerdictRecorded.evolve(state, event))
}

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
      const next = reconcileEvent(batchId, state, event, ordinal)
      if (R.isFailure(next)) return next
      state = next.success
    }
    return R.succeed(state)
  }
)

const ImportStep = S.Struct({
  ordinal: position.ordinal,
  expectedVersion: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  event: ReviewBatchEvent
})
const InvalidHistory = S.Struct({ ordinal: position.ordinal, batchId: BatchId, problem: Problem })

/**
 * Validate all sittings before returning a single append-ordered import plan.
 *
 * **Details**
 *
 * The ordinal counts facts across sittings from one. The expected version
 * counts preceding facts in this sitting, including duplicates and locks.
 * A failure reports both the global ordinal and the sitting's ordinal.
 *
 * **Gotchas**
 *
 * Keep physical source offsets and snapshot identity in the host. A version
 * alone cannot establish that a retried import used the same input.
 *
 * **Example** (Plan an empty history)
 *
 * ```ts
 * import { planVerdictImport } from "@beep/review-domain"
 *
 * const plan = planVerdictImport([])
 * ```
 *
 * @category migration
 */
export const planVerdictImport = (
  events: ReadonlyArray<typeof ReviewBatchEvent.Type>
): R.Result<ReadonlyArray<typeof ImportStep.Type>, typeof InvalidHistory.Type> => {
  const steps = A.empty<typeof ImportStep.Type>()
  let batches = HashMap.empty<
    string,
    { readonly state: typeof ReviewBatchState.State.Type; readonly version: number }
  >()
  for (const event of events) {
    const { batchId } = event.judgment
    const { state, version } = O.getOrElse(HashMap.get(batches, batchId), () => ({
      state: ReviewBatchState.initial,
      version: 0
    }))
    const ordinal = steps.length + 1
    const next = reconcileEvent(batchId, state, event, version + 1)
    if (R.isFailure(next)) return R.fail(InvalidHistory.make({ ordinal, batchId, problem: next.failure }))
    steps.push(ImportStep.make({ ordinal, expectedVersion: version, event }))
    batches = HashMap.set(batches, batchId, { state: next.success, version: version + 1 })
  }
  return R.succeed(steps)
}
