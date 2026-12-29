import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as Num from "effect/Number"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { EpochMillis, Judgment } from "./values/Judgment.value.ts"

const Revision = S.Struct({ itemId: Judgment.fields.itemId, revision: S.Int.check(S.isGreaterThan(0)) })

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

const highestRevision = (state: typeof State.Type, itemId: string) =>
  O.match(
    A.findFirst(state.revisions, (entry) => entry.itemId === itemId),
    {
      onNone: () => 0,
      onSome: (entry) => entry.revision
    }
  )

/** Allocate from the highest stored revision for this item.
 * @category state
 */
export const nextRevision: {
  (itemId: string): (state: typeof State.Type) => number
  (state: typeof State.Type, itemId: string): number
} = dual(2, (state: typeof State.Type, itemId: string) => Num.increment(highestRevision(state, itemId)))

/** Advance the per-item maximum without renumbering imported facts.
 * @category state
 */
export const advance: {
  (row: typeof Revision.Type): (state: typeof State.Type) => typeof State.Type.revisions
  (state: typeof State.Type, row: typeof Revision.Type): typeof State.Type.revisions
} = dual(2, (state: typeof State.Type, row: typeof Revision.Type) =>
  A.append(
    A.filter(state.revisions, (entry) => entry.itemId !== row.itemId),
    {
      itemId: row.itemId,
      revision: Num.max(row.revision, highestRevision(state, row.itemId))
    }
  )
)
