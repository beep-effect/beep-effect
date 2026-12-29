import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import * as TestClock from "effect/testing/TestClock"

import * as Domain from "@alchemy.run/domain"
import * as InMemory from "@alchemy.run/domain/InMemory"
import type { TriggerOf } from "@alchemy.run/domain/Policy"

import { Batch, LockBatch, Locked, RecordVerdict, Recorded, Review } from "./fixtures/Batch.aggregate.ts"

const batch = Batch.ref("A")
const recorded = Recorded.make({})
const locked = Locked.make({})
const segment = { commandId: "segment-1" }
const host = Review.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory))
const makeClient = Layer.build(host).pipe(Effect.map((services) => Context.get(services, Batch)))

it.effect("rejects a regressing envelope time without consuming the stream version or import ID", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    yield* TestClock.setTime(300)
    const refused = yield* client
      .import(
        batch,
        [
          { event: recorded, at: DateTime.makeUnsafe(200) },
          { event: locked, at: DateTime.makeUnsafe(100) }
        ],
        segment
      )
      .pipe(Effect.flip)
    expect(refused).toMatchObject({ _tag: "ImportOutOfOrder", index: 1 })
    const empty = yield* client.get(batch)
    expect(empty).toEqual({ locked: false, recorded: false })
    const receipt = yield* client.import(batch, [recorded, locked], segment)
    expect(receipt.version).toBe(2)
    const imported = yield* client.get(batch)
    expect(imported).toEqual({ locked: true, recorded: true })
  })
)

it.effect("a receipt identifies an import attempt but cannot establish that retry input matches", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const first = yield* client.import(batch, [recorded], segment)
    const repeated = yield* client.import(batch, [recorded], segment)
    const changed = yield* client.import(batch, [locked], segment)
    expect(first.version).toBe(1)
    expect(repeated.events).toEqual([recorded])
    expect(changed.events).toEqual([recorded])
    const afterRetry = yield* client.get(batch)
    expect(afterRetry).toEqual({ locked: false, recorded: true })

    const next = { commandId: "segment-2" }
    const stale = yield* client.import(batch, [locked], next).pipe(Effect.flip)
    expect(stale).toMatchObject({ _tag: "UnexpectedVersion", expected: 0, version: 1 })
    const final = yield* client.import(batch, [locked], { ...next, expectedVersion: first.version })
    expect(final.version).toBe(2)
    const afterLock = yield* client.get(batch)
    expect(afterLock).toEqual({ locked: true, recorded: true })
    const other = yield* client.import(Batch.ref("B"), [recorded], segment)
    expect(other.version).toBe(1)
  })
)

it.effect("checking only the final state misses a lock before the first recorded verdict", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const prefix = yield* client.import(batch, [locked], segment)
    const invalidPrefix = yield* client.get(batch)
    expect(invalidPrefix).toEqual({ locked: true, recorded: false })
    yield* client.import(batch, [recorded], { commandId: "segment-2", expectedVersion: prefix.version })
    const valid = Batch.ref("B")
    yield* client.import(valid, [recorded, locked], segment)
    const invalidFinal = yield* client.get(batch)
    const validFinal = yield* client.get(valid)
    expect(invalidFinal).toEqual(validFinal)
  })
)

class Notice extends Domain.Policy("Notice", { from: Batch, on: [Recorded, Locked] }) {}
class ReviewWithNotice extends Domain.Model("ReviewWithNotice", { aggregates: [Batch], policies: [Notice] }) {}

it.effect("import and retry fold both facts without notifying a policy that handles live verdicts", () =>
  Effect.gen(function* () {
    const notices = yield* Ref.make(A.empty<string>())
    const policy = Notice.toLayer(
      Effect.succeed(({ event }: TriggerOf<typeof Notice>) => Ref.update(notices, A.append(event._tag)))
    )
    const memory = InMemory.make({ manual: true })
    const services = yield* ReviewWithNotice.layer(policy).pipe(Layer.provide(memory.layer), Layer.build)
    const client = Context.get(services, Batch)
    yield* client.import(batch, [recorded, locked], segment)
    yield* client.import(batch, [recorded, locked], segment)
    yield* memory.control.drain
    const restored = yield* client.get(batch)
    const historical = yield* Ref.get(notices)
    expect(restored).toEqual({ locked: true, recorded: true })
    expect(historical).toEqual([])
    yield* client.send(RecordVerdict.make({ batchId: "B" }))
    yield* client.send(LockBatch.make({ batchId: "B" }))
    yield* memory.control.drain
    const live = yield* Ref.get(notices)
    expect(live).toEqual(["Recorded", "Locked"])
    expect(memory.control.failures).toEqual([])
  })
)
