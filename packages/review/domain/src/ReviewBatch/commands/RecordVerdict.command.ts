import { dual } from "effect/Function"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import { BatchAlreadyLocked } from "../BatchAlreadyLocked.rejection.ts"
import type { State } from "../ReviewBatch.state.ts"
import { nextRevision } from "../ReviewBatch.state.ts"
import * as VerdictRecorded from "../events/VerdictRecorded.event.ts"
import { Judgment } from "../values/Judgment.value.ts"

/** Submit a judgment without allowing the caller to allocate the revision.
 * @category commands
 */
export class Command extends Domain.Command("RecordVerdict", {
  input: { judgment: Judgment },
  events: [VerdictRecorded.Event],
  rejects: [BatchAlreadyLocked]
}) {}

/** Refuse every write to a closed batch, including withdrawals.
 * @category commands
 */
export const decide: {
  (command: Command): (state: typeof State.Type) => VerdictRecorded.Event[] | BatchAlreadyLocked
  (state: typeof State.Type, command: Command): VerdictRecorded.Event[] | BatchAlreadyLocked
} = dual(2, (state: typeof State.Type, { judgment }: Command) =>
  O.isSome(state.lockedAt)
    ? BatchAlreadyLocked.make({ batchId: judgment.batchId, lockedAt: state.lockedAt.value })
    : [VerdictRecorded.Event.make({ judgment, revision: nextRevision(state, judgment.itemId) })]
)
