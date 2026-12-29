import { expect, it } from "@effect/vitest"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"

import { Batch, BatchClosed, Judgment, LockBatch, RecordVerdict, Review, VerdictRecorded } from "@beep/review-domain"

const host = Review.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory))
const judgment = (itemId: string, at: number, batchId = "A") =>
  Judgment.make({
    batchId,
    itemId,
    recordedAt: DateTime.makeUnsafe(at),
    verdict: "right",
    note: O.some(itemId)
  })
const lock = LockBatch.make({ batchId: "A", lockedAt: DateTime.makeUnsafe(400) })
const record = (itemId: string, at: number, batchId = "A") =>
  RecordVerdict.make({ judgment: judgment(itemId, at, batchId) })

it.effect("an empty batch refuses a lock and revisions stay local to the item and sitting", () =>
  Effect.gen(function* () {
    const client = yield* Batch
    const empty = yield* Effect.flip(client.send(lock))
    expect(empty._tag).toBe("BatchEmpty")
    const first = yield* client.send(record("x", 300))
    const other = yield* client.send(record("x", 200, "B"))
    const second = yield* client.send(record("x", 100))
    expect(first.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 300), revision: 1 })])
    expect(other.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 200, "B"), revision: 1 })])
    expect(second.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 100), revision: 2 })])
  }).pipe(Effect.provide(host))
)

it.effect("lock copies the later timestamp tie but increments the highest revision, even after import", () =>
  Effect.gen(function* () {
    const client = yield* Batch
    const chosen = judgment("y", 300)
    yield* client.import(
      Batch.ref("A"),
      [
        VerdictRecorded.make({ judgment: judgment("y", 100), revision: 9 }),
        VerdictRecorded.make({ judgment: judgment("x", 300), revision: 1 }),
        VerdictRecorded.make({ judgment: chosen, revision: 2 }),
        VerdictRecorded.make({ judgment: judgment("z", 200), revision: 12 })
      ],
      { commandId: "history" }
    )
    const closed = yield* client.send(lock)
    expect(closed.events).toEqual([BatchClosed.make({ judgment: chosen, revision: 10, lockedAt: lock.lockedAt })])
    const refused = yield* Effect.flip(client.send(record("x", 500)))
    const repeated = yield* Effect.flip(
      client.send(LockBatch.make({ batchId: "A", lockedAt: DateTime.makeUnsafe(600) }))
    )
    for (const error of [refused, repeated])
      expect(error).toMatchObject({ _tag: "BatchLocked", batchId: "A", lockedAt: lock.lockedAt })
  }).pipe(Effect.provide(host))
)
