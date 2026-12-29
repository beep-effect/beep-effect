import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import { BatchState } from "./Batch.state.ts"
import * as LockBatch from "./commands/LockBatch.command.ts"
import * as RecordVerdict from "./commands/RecordVerdict.command.ts"
import * as BatchClosed from "./events/BatchClosed.event.ts"
import * as VerdictRecorded from "./events/VerdictRecorded.event.ts"
import { BatchId } from "./values/Judgment.value.ts"

/** Serialize verdicts and locks by sitting while numbering each item independently.
 * @category aggregates
 */
export class Batch extends Domain.Aggregate("Batch", {
  id: BatchId,
  state: BatchState,
  initial: { revisions: [], closing: O.none(), lockedAt: O.none() },
  commands: [RecordVerdict.Command, LockBatch.Command],
  keyOf: (command) => (command._tag === "RecordVerdict" ? command.judgment.batchId : command.batchId),
  decide: { RecordVerdict: RecordVerdict.decide, LockBatch: LockBatch.decide },
  evolve: { VerdictRecorded: VerdictRecorded.evolve, BatchClosed: BatchClosed.evolve },
  invariants: { LockRequiresJudgment: (state) => O.isNone(state.lockedAt) || O.isSome(state.closing) },
  transitions: { NoWritesAfterLock: ({ before, events }) => O.isNone(before.lockedAt) || events.length === 0 }
}) {}
