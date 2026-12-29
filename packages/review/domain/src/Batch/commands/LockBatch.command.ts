import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { BatchState } from "../Batch.state.ts"
import { nextRevision } from "../Batch.state.ts"
import { BatchEmpty } from "../BatchEmpty.rejection.ts"
import { BatchLocked } from "../BatchLocked.rejection.ts"
import * as BatchClosed from "../events/BatchClosed.event.ts"
import { BatchId } from "../values/Judgment.value.ts"

/** Close one sitting at a host-supplied time.
 * @category commands
 */
export class Command extends Domain.Command("LockBatch", {
  input: { batchId: BatchId, lockedAt: S.DateTimeUtcFromMillis },
  events: [BatchClosed.Event],
  rejects: [BatchLocked, BatchEmpty]
}) {}

/** Lock the most recent judgment with the next revision of its own item.
 * @category commands
 */
export const decide = (state: typeof BatchState.Type, { batchId, lockedAt }: Command) => {
  if (O.isSome(state.lockedAt)) return BatchLocked.make({ batchId, lockedAt: state.lockedAt.value })
  if (O.isNone(state.closing)) return BatchEmpty.make({ batchId })
  const judgment = state.closing.value
  return [BatchClosed.Event.make({ judgment, lockedAt, revision: nextRevision(state, judgment.itemId) })]
}
