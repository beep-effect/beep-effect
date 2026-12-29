import * as A from "effect/Array"
import * as Num from "effect/Number"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { EpochMillis, Judgment } from "./values/Judgment.value.ts"

const RevisionNumber = S.Int.check(S.isGreaterThan(0))
const Revision = S.Struct({ itemId: Judgment.fields.itemId, revision: RevisionNumber })

/** Both facts preserve the numbered judgment for the original sitting.
 * @category events
 */
export const NumberedJudgment = S.Struct({ judgment: Judgment, revision: RevisionNumber })

/** Replay a single event in either argument order.
 * @category state
 */
export type Evolve<E> = {
  (event: E): (state: typeof State.Type) => typeof State.Type
  (state: typeof State.Type, event: E): typeof State.Type
}

/** Keep one revision maximum per item independently of judgment recency.
 * @category state
 */
export const State = S.Struct({
  revisions: S.Array(Revision),
  closing: S.OptionFromOptionalKey(Judgment),
  lockedAt: S.OptionFromOptionalKey(EpochMillis)
})

/** An empty sitting has no closing judgment or lock.
 * @category state
 */
export const initial = State.make({ revisions: [], closing: O.none(), lockedAt: O.none() })

const highestRevision = (revisions: typeof State.Type.revisions, itemId: string) =>
  O.match(
    A.findFirst(revisions, (entry) => entry.itemId === itemId),
    {
      onNone: () => 0,
      onSome: (entry) => entry.revision
    }
  )

/** Allocate from the highest stored revision for this item.
 * @category state
 */
export function nextRevision({
  revisions,
  itemId
}: {
  readonly revisions: typeof State.Type.revisions
  readonly itemId: string
}) {
  const current = highestRevision(revisions, itemId)
  return current >= 9007199254740991 ? O.none() : O.some(Num.increment(current))
}

/** Advance the per-item maximum without renumbering imported facts.
 * @category state
 */
export function advance({
  revisions,
  row
}: {
  readonly revisions: typeof State.Type.revisions
  readonly row: typeof NumberedJudgment.Type
}) {
  return A.append(
    A.filter(revisions, (entry) => entry.itemId !== row.judgment.itemId),
    {
      itemId: row.judgment.itemId,
      revision: Num.max(row.revision, highestRevision(revisions, row.judgment.itemId))
    }
  )
}
