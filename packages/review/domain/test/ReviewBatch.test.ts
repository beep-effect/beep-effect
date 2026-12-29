import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"
import * as Explore from "@alchemy.run/domain/Explore"

import {
  BatchLocked,
  Judgment,
  LockBatch,
  RecordVerdict,
  Review,
  ReviewBatch,
  VerdictRecorded,
  reconcileBatch
} from "@beep/review-domain"

const host = Review.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory))
const makeClient = Layer.build(host).pipe(Effect.map((services) => Context.get(services, ReviewBatch)))
const judgment = (itemId: string, at: number, batchId = "A") =>
  Judgment.make({
    batchId,
    itemId,
    recordedAt: at,
    verdict: "right",
    note: O.some(itemId)
  })
const lock = LockBatch.make({ batchId: "A", lockedAt: 400 })
const record = (itemId: string, at: number, batchId = "A") =>
  RecordVerdict.make({ judgment: judgment(itemId, at, batchId) })

it.effect("an empty batch refuses a lock and revisions stay local to the item and sitting", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const empty = yield* Effect.flip(client.send(lock))
    expect(empty._tag).toBe("BatchEmpty")
    const first = yield* client.send(record("x", 300))
    const other = yield* client.send(record("x", 200, "B"))
    const second = yield* client.send(record("x", 100))
    expect(first.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 300), revision: 1 })])
    expect(other.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 200, "B"), revision: 1 })])
    expect(second.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 100), revision: 2 })])
  })
)

it.effect("lock copies the later timestamp tie but increments the highest revision, even after import", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const chosen = judgment("y", 300)
    yield* client.import(
      ReviewBatch.ref("A"),
      [
        VerdictRecorded.make({ judgment: judgment("y", 100), revision: 9 }),
        VerdictRecorded.make({ judgment: judgment("x", 300), revision: 1 }),
        VerdictRecorded.make({ judgment: chosen, revision: 2 }),
        VerdictRecorded.make({ judgment: judgment("z", 200), revision: 12 })
      ],
      { commandId: "history" }
    )
    const closed = yield* client.send(lock)
    expect(closed.events).toEqual([BatchLocked.make({ judgment: chosen, revision: 10, lockedAt: lock.lockedAt })])
    const refused = yield* Effect.flip(client.send(record("x", 500)))
    const repeated = yield* Effect.flip(client.send(LockBatch.make({ batchId: "A", lockedAt: 600 })))
    for (const error of [refused, repeated])
      expect(error).toMatchObject({ _tag: "BatchAlreadyLocked", batchId: "A", lockedAt: lock.lockedAt })
  })
)

const first = VerdictRecorded.make({ judgment: judgment("x", 300), revision: 2 })
const closed = BatchLocked.make({ judgment: judgment("x", 300), revision: 3, lockedAt: lock.lockedAt })

it.effect("reconciliation agrees with Alchemy on duplicates, ties and out-of-order revisions", () =>
  Effect.gen(function* () {
    const events = [
      VerdictRecorded.make({ judgment: judgment("x", 100), revision: 8 }),
      VerdictRecorded.make({ judgment: judgment("y", 300), revision: 10 }),
      first,
      first,
      BatchLocked.make({ ...closed, revision: 9 })
    ]
    const client = yield* makeClient
    const batch = ReviewBatch.ref("A")
    const initial = yield* client.get(batch)
    expect(reconcileBatch("A", [])).toEqual(R.succeed(initial))
    const receipt = yield* client.import(batch, events, { commandId: "ordered" })
    expect(receipt.version).toBe(5)
    const restored = yield* client.get(batch)
    expect(reconcileBatch("A", events)).toEqual(R.succeed(restored))
    expect(restored.closing).toEqual(O.some(first.judgment))
    expect(restored.lockedAt).toEqual(O.some(lock.lockedAt))
  })
)

it.effect("rejects the first inconsistent fact with its one-based position in the sitting", () =>
  Effect.sync(() => {
    const wrong = VerdictRecorded.make({ judgment: judgment("x", 300, "B"), revision: 1 })
    const changed = BatchLocked.make({ ...closed, judgment: Judgment.make({ ...first.judgment, note: O.none() }) })
    const stale = BatchLocked.make({ ...closed, revision: 2 })
    const again = BatchLocked.make({ ...closed, lockedAt: 100, revision: 4 })
    expect(reconcileBatch("A", [closed, first])).toMatchObject({ failure: { _tag: "EmptyLock", ordinal: 1 } })
    expect(reconcileBatch("A", [first, wrong, closed])).toMatchObject({ failure: { _tag: "WrongBatch", ordinal: 2 } })
    expect(reconcileBatch("A", [first, changed])).toMatchObject({ failure: { _tag: "ChangedJudgment", ordinal: 2 } })
    expect(reconcileBatch("A", [first, stale])).toMatchObject({ failure: { _tag: "WrongLockRevision", ordinal: 2 } })
    expect(reconcileBatch("A", [first, closed, again])).toMatchObject({ failure: { _tag: "RepeatedLock", ordinal: 3 } })
    expect(reconcileBatch("A", [first, closed, first])).toMatchObject({
      failure: { _tag: "VerdictAfterLock", ordinal: 3 }
    })
  })
)

it.effect("accepts both UTC millisecond limits and refuses fractions and impossible dates", () =>
  Effect.sync(() => {
    const valid = S.is(Judgment.fields.recordedAt)
    for (const bound of [-8640000000000000, 8640000000000000]) expect(valid(bound)).toBe(true)
    for (const invalid of [-8640000000000001, 8640000000000001, 0.5]) expect(valid(invalid)).toBe(false)
  })
)

it.layer(NodeServices.layer)("ReviewBatch exploration", (it) => {
  it.effect(
    "reaches every verdict and lock outcome through three commands",
    () =>
      Effect.gen(function* () {
        const source = new URL("../src/ReviewBatch/ReviewBatch.aggregate.ts", import.meta.url)
        const report = yield* Explore.check(ReviewBatch, { source, depth: 3, budget: 1000 })
        expect(report.complete).toBe(3)
        expect(report.outcomes).toHaveLength(5)
        for (const outcome of report.outcomes) expect(outcome.story, outcome.tag).toBeDefined()
        expect(report.invariants).toHaveLength(2)
        for (const rule of report.invariants) expect(rule.states).toBeGreaterThan(0)
        expect(report.undecided).toEqual([])
        expect(report.disagreements).toEqual([])
        expect(report.unread).toEqual([])
      }),
    60000
  )
})
