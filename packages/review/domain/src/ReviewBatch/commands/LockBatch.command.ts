import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { BatchAlreadyLocked } from "../BatchAlreadyLocked.rejection.ts"
import { BatchEmpty } from "../BatchEmpty.rejection.ts"
import type { State } from "../ReviewBatch.state.ts"
import { nextRevision } from "../ReviewBatch.state.ts"
import * as BatchLocked from "../events/BatchLocked.event.ts"
import { BatchId } from "../values/Judgment.value.ts"

/** Close one sitting at a host-supplied time.
 * @category commands
 */
export class Command extends Domain.Command("LockBatch", {
  input: { batchId: BatchId, lockedAt: S.DateTimeUtcFromMillis },
  events: [BatchLocked.Event],
  rejects: [BatchAlreadyLocked, BatchEmpty]
}) {}

/** Lock the most recent judgment with the next revision of its own item.
 * @category commands
 */
export const decide: {
  (command: Command): (state: typeof State.Type) => BatchLocked.Event[] | BatchAlreadyLocked | BatchEmpty
  (state: typeof State.Type, command: Command): BatchLocked.Event[] | BatchAlreadyLocked | BatchEmpty
} = dual(2, (state: typeof State.Type, { batchId, lockedAt }: Command) => {
  if (O.isSome(state.lockedAt)) return BatchAlreadyLocked.make({ batchId, lockedAt: state.lockedAt.value })
  if (O.isNone(state.closing)) return BatchEmpty.make({ batchId })
  const judgment = state.closing.value
  return [BatchLocked.Event.make({ judgment, lockedAt, revision: nextRevision(state, judgment.itemId) })]
})
