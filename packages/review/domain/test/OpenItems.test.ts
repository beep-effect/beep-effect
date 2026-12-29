import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import { Judgment, Review, ReviewMemory } from "@beep/review-domain"
import { VerdictRowsMemory } from "@beep/review-domain/ReviewBatch/VerdictRows.memory"
import { PositionedVerdict, VerdictRows } from "@beep/review-domain/ReviewBatch/VerdictRows.port"

class ReviewApi extends Domain.Api("ReviewApi", {
  model: Review,
  commands: ["RecordVerdict", "LockBatch"],
  queries: ["OpenItems"],
  streams: [],
  views: []
}) {}

const item = (itemId: string) => ({ itemId, kind: "drawing" }) satisfies { itemId: string; kind: "drawing" }
const judgment = (batchId: string, recordedAt: number, verdict: typeof Judgment.Type.verdict) =>
  Judgment.make({ itemId: "x", batchId, recordedAt, verdict, note: O.none() })

it.layer(ReviewMemory)("Review reads", (it) => {
  it.effect("selects by timestamp then append across batches without promoting locks", () =>
    Effect.gen(function* () {
      const api = yield* ReviewApi.clientInProcess
      const items = [item("y"), item("x"), item("y")]
      const initial = yield* api.OpenItems({ items: [...items, { itemId: "q", kind: "question" }] })
      expect(initial).toEqual(items)
      const first = yield* api.RecordVerdict({ judgment: judgment("A", 100, "right") })
      const closed = [item("y"), item("y")]
      const afterFirst = yield* api.OpenItems({ items }, { atLeast: { stream: first.stream, version: first.version } })
      expect(afterFirst).toEqual(closed)
      const older = yield* api.RecordVerdict({ judgment: judgment("A", 50, "partly") })
      const afterOlder = yield* api.OpenItems({ items }, { atLeast: { stream: older.stream, version: older.version } })
      expect(afterOlder).toEqual(closed)
      const tie = yield* api.RecordVerdict({ judgment: judgment("B", 100, "withdrawn") })
      const afterTie = yield* api.OpenItems({ items }, { atLeast: { stream: tie.stream, version: tie.version } })
      expect(afterTie).toEqual(items)
      const lock = yield* api.LockBatch({ batchId: "A", lockedAt: 300 })
      const afterLock = yield* api.OpenItems({ items }, { atLeast: { stream: lock.stream, version: lock.version } })
      expect(afterLock).toEqual(items)
      const wrong = yield* api.RecordVerdict({ judgment: judgment("B", 200, "wrong") })
      const afterWrong = yield* api.OpenItems({ items }, { atLeast: { stream: wrong.stream, version: wrong.version } })
      expect(afterWrong).toEqual(closed)
      const partial = yield* api.RecordVerdict({ judgment: judgment("C", 200, "partly") })
      const afterPartial = yield* api.OpenItems(
        { items },
        { atLeast: { stream: partial.stream, version: partial.version } }
      )
      expect(afterPartial).toEqual(items)
    })
  )
})

it.layer(VerdictRowsMemory)("Verdict replay", (it) => {
  it.effect("redelivery of an earlier tied judgment cannot displace the later append", () =>
    Effect.gen(function* () {
      const rows = yield* VerdictRows
      const earlier = PositionedVerdict.make({ judgment: judgment("A", 100, "right"), revision: 9, position: 1 })
      const later = PositionedVerdict.make({ judgment: judgment("B", 100, "partly"), revision: 1, position: 2 })
      yield* rows.applyBatch([earlier, later])
      yield* rows.applyBatch([earlier])
      const retried = yield* rows.latest
      expect(HashMap.get(retried, "x")).toEqual(O.some(later))
      yield* rows.applyBatch([later])
      const latest = yield* rows.latest
      expect(HashMap.get(latest, "x")).toEqual(O.some(later))
    })
  )
})
