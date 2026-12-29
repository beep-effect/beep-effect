import { dual } from "effect/Function"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import { BatchAlreadyLocked } from "../BatchAlreadyLocked.rejection.ts"
import type { State } from "../ReviewBatch.state.ts"
import { nextRevision } from "../ReviewBatch.state.ts"
import { RevisionExhausted } from "../RevisionExhausted.rejection.ts"
import * as VerdictRecorded from "../events/VerdictRecorded.event.ts"
import { Judgment } from "../values/Judgment.value.ts"

/** Submit a judgment without allowing the caller to allocate the revision.
 * @category commands
 */
export class Command extends Domain.Command("RecordVerdict", {
  input: { judgment: Judgment },
  events: [VerdictRecorded.Event],
  rejects: [RevisionExhausted, BatchAlreadyLocked]
}) {}

/** Refuse every write to a closed batch, including withdrawals.
 * @category commands
 */
export const decide: {
  (command: Command): (state: typeof State.Type) => VerdictRecorded.Event[] | RevisionExhausted | BatchAlreadyLocked
  (state: typeof State.Type, command: Command): VerdictRecorded.Event[] | RevisionExhausted | BatchAlreadyLocked
} = dual(2, (state: typeof State.Type, { judgment }: Command) => {
  if (O.isSome(state.lockedAt))
    return BatchAlreadyLocked.make({ batchId: judgment.batchId, lockedAt: state.lockedAt.value })
  return O.match(nextRevision({ revisions: state.revisions, itemId: judgment.itemId }), {
    onNone: () => RevisionExhausted.make({ batchId: judgment.batchId, itemId: judgment.itemId }),
    onSome: (revision) => [VerdictRecorded.Event.make({ judgment, revision })]
  })
})
