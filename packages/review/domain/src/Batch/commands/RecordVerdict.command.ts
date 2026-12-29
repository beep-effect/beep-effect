import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import type { BatchState } from "../Batch.state.ts"
import { nextRevision } from "../Batch.state.ts"
import { BatchLocked } from "../BatchLocked.rejection.ts"
import * as VerdictRecorded from "../events/VerdictRecorded.event.ts"
import { Judgment } from "../values/Judgment.value.ts"

/** Submit a judgment without allowing the caller to allocate the revision.
 * @category commands
 */
export class Command extends Domain.Command("RecordVerdict", {
  input: { judgment: Judgment },
  events: [VerdictRecorded.Event],
  rejects: [BatchLocked]
}) {}

/** Refuse every write to a closed batch, including withdrawals.
 * @category commands
 */
export const decide = (state: typeof BatchState.Type, { judgment }: Command) =>
  O.isSome(state.lockedAt)
    ? BatchLocked.make({ batchId: judgment.batchId, lockedAt: state.lockedAt.value })
    : [VerdictRecorded.Event.make({ judgment, revision: nextRevision(state, judgment.itemId) })]
