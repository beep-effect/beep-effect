import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Ref from "effect/Ref"

import type { PositionedVerdict } from "./VerdictRows.port.ts"
import { VerdictRows } from "./VerdictRows.port.ts"

type Row = typeof PositionedVerdict.Type

const keepLatest = (latest: HashMap.HashMap<string, Row>, row: Row) => {
  const { itemId, recordedAt } = row.judgment
  const current = HashMap.get(latest, itemId)
  if (O.isSome(current)) {
    const prior = current.value
    if (prior.judgment.recordedAt > recordedAt) return latest
    if (prior.judgment.recordedAt === recordedAt && prior.position >= row.position) return latest
  }
  return HashMap.set(latest, itemId, row)
}

/** Rebuild the item index from ordered projection deliveries, tolerating retries.
 * @category layers
 */
export const VerdictRowsMemory = Layer.effect(
  VerdictRows,
  Effect.gen(function* () {
    const index = yield* Ref.make(HashMap.empty<string, Row>())
    return VerdictRows.of({
      applyBatch: Effect.fn("VerdictRows.applyBatch")((rows: ReadonlyArray<Row>) =>
        Ref.update(index, (latest) => A.reduce(rows, latest, keepLatest))
      ),
      latest: Ref.get(index)
    })
  })
)
