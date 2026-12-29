import * as A from "effect/Array"
import * as Num from "effect/Number"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { Judgment } from "./values/Judgment.value.ts"

const Revision = S.Struct({ itemId: Judgment.fields.itemId, revision: S.Int.check(S.isGreaterThan(0)) })

/** Keep one revision maximum per item independently of judgment recency.
 * @category state
 */
export const BatchState = S.Struct({
  revisions: S.Array(Revision),
  closing: S.OptionFromOptionalKey(Judgment),
  lockedAt: S.OptionFromOptionalKey(S.DateTimeUtcFromMillis)
})

const highestRevision = (state: typeof BatchState.Type, itemId: string) =>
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
export const nextRevision = (state: typeof BatchState.Type, itemId: string) =>
  Num.increment(highestRevision(state, itemId))

/** Advance the per-item maximum without renumbering imported facts.
 * @category state
 */
export const advance = (state: typeof BatchState.Type, row: typeof Revision.Type) =>
  A.append(
    A.filter(state.revisions, (entry) => entry.itemId !== row.itemId),
    {
      itemId: row.itemId,
      revision: Num.max(row.revision, highestRevision(state, row.itemId))
    }
  )
