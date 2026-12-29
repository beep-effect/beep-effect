import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import * as ReviewBatchState from "./ReviewBatch.state.ts"
import * as LockBatch from "./commands/LockBatch.command.ts"
import * as RecordVerdict from "./commands/RecordVerdict.command.ts"
import * as BatchLocked from "./events/BatchLocked.event.ts"
import * as VerdictRecorded from "./events/VerdictRecorded.event.ts"
import { BatchId } from "./values/Judgment.value.ts"

/** Serialize verdicts and locks by sitting while numbering each item independently.
 * @category aggregates
 */
export class ReviewBatch extends Domain.Aggregate("ReviewBatch", {
  id: BatchId,
  state: ReviewBatchState.State,
  initial: ReviewBatchState.initial,
  commands: [RecordVerdict.Command, LockBatch.Command],
  keyOf: (command) => (command._tag === "RecordVerdict" ? command.judgment.batchId : command.batchId),
  decide: { RecordVerdict: RecordVerdict.decide, LockBatch: LockBatch.decide },
  evolve: { VerdictRecorded: VerdictRecorded.evolve, BatchLocked: BatchLocked.evolve },
  invariants: { LockRequiresJudgment: (state) => O.isNone(state.lockedAt) || O.isSome(state.closing) },
  transitions: { NoWritesAfterLock: ({ before, events }) => O.isNone(before.lockedAt) || events.length === 0 }
}) {}
