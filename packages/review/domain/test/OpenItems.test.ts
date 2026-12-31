import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as R from "effect/Result"
import * as S from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"

import * as Domain from "@alchemy.run/domain"
import * as InMemory from "@alchemy.run/domain/InMemory"
import { RuntimeContext } from "alchemy/RuntimeContext"

import {
  BatchLocked,
  Judgment,
  RecordVerdict,
  Review,
  ReviewBatch,
  ReviewMemory,
  VerdictRecorded,
  planVerdictImport
} from "@beep/review-domain"
import { ReviewLive } from "@beep/review-domain/Review.model"
import { LatestVerdicts } from "@beep/review-domain/ReviewBatch/LatestVerdicts.projection"
import { VerdictRowsMemory } from "@beep/review-domain/ReviewBatch/VerdictRows.memory"
import { PositionedVerdict, VerdictRows } from "@beep/review-domain/ReviewBatch/VerdictRows.port"

class ReviewApi extends Domain.Api("ReviewApi", {
  model: Review,
  commands: ["RecordVerdict", "LockBatch"],
  queries: ["OpenItems", "LatestByItem"],
  streams: [],
  views: []
}) {}

const item = (itemId: string) => ({ itemId, kind: "drawing" }) satisfies { itemId: string; kind: "drawing" }
const judgment = (batchId: string, recordedAt: number, verdict: typeof Judgment.Type.verdict) =>
  Judgment.make({ itemId: "x", batchId, recordedAt, verdict, note: O.none() })

it.effect("reports a stalled verdict projection and serves the same receipt after delivery resumes", () =>
  Effect.gen(function* () {
    const memory = InMemory.make({ manual: true })
    const services = yield* ReviewLive.pipe(Layer.provide(memory.layer), Layer.build)
    const api = yield* Effect.provide(ReviewApi.clientInProcess, services)
    const items = [item("x"), item("y")]
    const { stream, version } = yield* api.RecordVerdict({ judgment: judgment("A", 100, "right") })
    const stale = yield* api.OpenItems({ items })
    expect(stale).toEqual(items)
    const read = api.OpenItems({ items }, { atLeast: { stream, version } })
    const progress = LatestVerdicts.caughtUp({ stream, version }, { timeout: "25 millis" })
    const failure = yield* Effect.flip(Effect.provide(progress, services))
    expect(failure).toMatchObject({
      _tag: "ConsistencyTimeout",
      view: "LatestVerdicts",
      key: "judgments",
      stream,
      version
    })
    const retry = yield* Effect.forkChild(read)
    yield* TestClock.adjust("1 second")
    expect(retry.pollUnsafe()).toBeUndefined()
    yield* memory.control.drain
    yield* TestClock.adjust("1 second")
    const fresh = yield* Fiber.join(retry)
    expect(fresh).toEqual([item("y")])
  })
)

it.effect("retries a committed verdict after the projection wait times out without spending a second revision", () =>
  Effect.gen(function* () {
    const memory = InMemory.make({ manual: true })
    const services = yield* ReviewLive.pipe(Layer.provide(memory.layer), Layer.build)
    const api = yield* Effect.provide(ReviewApi.clientInProcess, services)
    const input = { judgment: judgment("A", 100, "right") }
    const commandId = "stalled-verdict"
    const send = () => api.RecordVerdict(input, { commandId, consistency: "strong" })
    const originalReceipt = yield* send()
    const progress = LatestVerdicts.caughtUp(originalReceipt, { timeout: "25 millis" })
    const failure = yield* Effect.flip(Effect.provide(progress, services))
    expect(failure).toMatchObject({ _tag: "ConsistencyTimeout", view: "LatestVerdicts", version: 1 })
    const changed = { judgment: judgment("A", 101, "wrong") }
    const refused = yield* Effect.flip(api.RecordVerdict(changed, { commandId }))
    expect(refused).toMatchObject({ _tag: "CommandIdReused", commandId })
    yield* memory.control.drain
    const receipt = yield* send()
    expect(receipt).toEqual(originalReceipt)
    expect(failure).toMatchObject({ stream: receipt.stream, version: receipt.version })
    const latest = yield* api.LatestByItem({}, { atLeast: { stream: receipt.stream, version: receipt.version } })
    expect(HashMap.get(latest, "x")).toMatchObject(O.some({ ...input, revision: 1 }))
    const next = yield* api.RecordVerdict(changed, { commandId: "next-verdict" })
    expect(next.version).toBe(2)
    yield* memory.control.drain
    const updated = yield* api.LatestByItem({})
    expect(HashMap.get(updated, "x")).toMatchObject(O.some({ ...changed, revision: 2 }))
  })
)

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
      const latest = yield* api.LatestByItem(
        {},
        { atLeast: A.map([tie, lock], ({ stream, version }) => ({ stream, version })) }
      )
      expect(HashMap.get(latest, "x")).toMatchObject(O.some({ judgment: judgment("B", 100, "withdrawn"), revision: 1 }))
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

const original = VerdictRecorded.make({ judgment: judgment("X", 200, "right"), revision: 8 })
const middle = VerdictRecorded.make({ judgment: judgment("Y", 200, "wrong"), revision: 4 })
const last = VerdictRecorded.make({ judgment: judgment("X", 200, "withdrawn"), revision: 2 })
const closing = BatchLocked.make({ judgment: middle.judgment, revision: 5, lockedAt: 300 })
const history = [original, original, middle, last, closing]

it.effect("rejects a late inconsistent fact with global and sitting ordinals before import", () =>
  Effect.sync(() => {
    const plan = planVerdictImport([...history, middle])
    expect(R.getFailure(plan)).toEqual(
      O.some({ ordinal: 6, batchId: "Y", problem: { _tag: "VerdictAfterLock", ordinal: 3 } })
    )
    expect(planVerdictImport([])).toEqual(R.succeed([]))
  })
)

it.layer(ReviewMemory)("Historical reads", (it) => {
  it.effect("imports interleaved sittings, retries the same plan and continues the original revision series", () =>
    Effect.gen(function* () {
      const client = yield* ReviewBatch
      const api = yield* ReviewApi.clientInProcess
      const plan = R.getOrThrow(planVerdictImport(history))
      expect(A.map(plan, (step) => step.expectedVersion)).toEqual([0, 1, 0, 2, 1])
      expect(A.map(plan, (step) => step.event)).toEqual(history)
      const items = [item("x")]
      for (const [index, step] of A.appendAll(plan, plan).entries()) {
        const target = ReviewBatch.ref(step.event.judgment.batchId)
        const receipt = yield* client.import(target, [step.event], {
          commandId: `fixture-import-${step.ordinal}`,
          expectedVersion: step.expectedVersion
        })
        expect(receipt.events).toEqual([step.event])
        expect(receipt.version).toBe(step.expectedVersion + 1)
        const open = yield* api.OpenItems({ items }, { atLeast: { stream: receipt.stream, version: receipt.version } })
        expect(open).toEqual(index < 3 ? [] : items)
      }
      const refused = yield* Effect.flip(client.send(RecordVerdict.make({ judgment: judgment("Y", 201, "right") })))
      expect(refused).toMatchObject({ _tag: "BatchAlreadyLocked", batchId: "Y", lockedAt: 300 })
      const next = yield* client.send(RecordVerdict.make({ judgment: judgment("X", 201, "right") }))
      expect(next.events).toEqual([VerdictRecorded.make({ judgment: judgment("X", 201, "right"), revision: 9 })])
      const closed = yield* api.OpenItems({ items }, { atLeast: { stream: next.stream, version: next.version } })
      expect(closed).toEqual([])
    })
  )
})

class BatchActivity extends Domain.View("BatchActivity", {
  from: [ReviewBatch],
  key: S.String,
  keyOf: { ReviewBatch: () => "activity" },
  state: S.Struct({ recorded: S.Boolean }),
  initial: { recorded: false },
  evolve: { VerdictRecorded: () => ({ recorded: true }) }
}) {}

class ActivityModel extends Domain.Model("ActivityModel", {
  aggregates: [ReviewBatch],
  views: [BatchActivity]
}) {}

class ActivityApi extends Domain.Api("ActivityApi", {
  model: ActivityModel,
  commands: ["RecordVerdict"],
  queries: [],
  streams: [],
  views: []
}) {}

it.effect("reports a missed view predicate and satisfies it after a strong verdict command", () =>
  Effect.gen(function* () {
    const memory = InMemory.make({ manual: true })
    const services = yield* ActivityModel.layer(Layer.empty).pipe(Layer.provide(memory.layer), Layer.build)
    const api = yield* ActivityApi.clientInProcess.pipe(
      Effect.provideService(Domain.DefaultConsistency, "strong"),
      Effect.provide(services)
    )
    const view = yield* Effect.provide(BatchActivity, services)
    const key = "activity"
    const input = { judgment: judgment("A", 100, "right") }
    const wait = view.waitFor(key, { recorded: true }, { timeout: "25 millis" })
    const missed = yield* Effect.forkChild(Effect.flip(wait), { startImmediately: true })
    yield* TestClock.adjust("50 millis")
    const failure = yield* Fiber.join(missed)
    expect(failure).toMatchObject({ _tag: "WaitTimeout", view: "BatchActivity", key })
    yield* memory.control.drain
    const release = yield* Deferred.make<void>()
    const command = Deferred.await(release).pipe(Effect.andThen(api.RecordVerdict(input, { commandId: "activity" })))
    const pending = yield* Effect.forkChild(command, {
      startImmediately: true
    })
    expect(pending.pollUnsafe()).toBeUndefined()
    yield* memory.control.drain
    yield* Deferred.succeed(release, undefined)
    while (memory.control.commits.length === 0 && pending.pollUnsafe() === undefined) yield* Effect.yieldNow
    expect(memory.control.commits).toEqual([{ aggregate: "ReviewBatch", id: "A", index: 0 }])
    expect(pending.pollUnsafe()).toBeUndefined()
    while (pending.pollUnsafe() === undefined) {
      const delivered = yield* memory.control.step
      if (delivered) break
      yield* Effect.yieldNow
    }
    yield* memory.control.drain
    const receipt = yield* Fiber.join(pending)
    expect(receipt).toMatchObject({ stream: "ReviewBatch/A", version: 1 })
    const visible = yield* wait
    expect(visible).toEqual({ recorded: true })
  })
)

it.effect("checks a signed verdict receipt in a fresh service for the same stream, version and key", () =>
  Effect.gen(function* () {
    const secret = Redacted.make("synthetic Review receipt fixture A")
    const issuer = yield* Layer.build(Layer.merge(ReviewMemory, Domain.SecretReceiptKey(secret)))
    const api = yield* Effect.provide(ReviewApi.clientInProcess, issuer)
    const receipt = yield* api.RecordVerdict({ judgment: judgment("A", 100, "right") })
    const signature = O.getOrThrow(O.fromUndefinedOr(receipt.sig))
    expect(receipt.commits).toEqual([{ stream: receipt.stream, version: 1, sig: signature }])
    const verify = Effect.gen(function* () {
      const key = yield* Domain.ReceiptKey
      const original = yield* key.verify(receipt, signature)
      const later = yield* key.verify({ stream: receipt.stream, version: receipt.version + 1 }, signature)
      const other = yield* key.verify({ stream: "another-batch", version: receipt.version }, signature)
      const malformed = yield* key.verify(receipt, "!")
      return { original, later, other, malformed }
    })
    const fresh = yield* Layer.build(Layer.merge(RuntimeContext.phantom, Domain.SecretReceiptKey(secret)))
    const checked = yield* Effect.provide(verify, fresh)
    expect(checked).toEqual({ original: true, later: false, other: false, malformed: false })
    const rotated = Domain.SecretReceiptKey(Redacted.make("synthetic Review receipt fixture B"))
    const replacement = yield* Layer.build(Layer.merge(RuntimeContext.phantom, rotated))
    const rejected = yield* Effect.provide(verify, replacement)
    expect(rejected).toEqual({ original: false, later: false, other: false, malformed: false })
  })
)

it.layer(Layer.mergeAll(ReviewMemory, RuntimeContext.phantom, Domain.SecretReceiptKey(Effect.fail("unavailable"))))(
  "Unavailable receipt key",
  (it) => {
    it.effect("keeps a committed verdict readable when signing fails", () =>
      Effect.gen(function* () {
        const api = yield* ReviewApi.clientInProcess
        const receipt = yield* api.RecordVerdict({ judgment: judgment("A", 100, "right") })
        expect(receipt.sig).toBeUndefined()
        const key = yield* Domain.ReceiptKey
        const failure = yield* Effect.flip(key.sign(receipt))
        expect(failure).toBeInstanceOf(Domain.ReceiptKeyError)
        const write = { stream: receipt.stream, version: 1 }
        expect(receipt.commits).toEqual([write])
        const open = yield* api.OpenItems({ items: [item("x")] }, { atLeast: write })
        expect(open).toEqual([])
      })
    )
  }
)
