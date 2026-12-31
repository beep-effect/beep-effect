import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as Explore from "@alchemy.run/domain/Explore"
import * as Prove from "@alchemy.run/domain/Prove"

import {
  BatchAlreadyLocked,
  BatchLocked,
  Judgment,
  LockBatch,
  RecordVerdict,
  ReviewBatch,
  ReviewMemory,
  VerdictRecorded,
  reconcileBatch
} from "@beep/review-domain"
import { advance, nextRevision } from "@beep/review-domain/ReviewBatch/ReviewBatch.state"
import { atRegistration } from "@beep/test-runner/Registration"

import { proofResult } from "./fixtures/ProofResult.fixture.ts"
import { RevisionStep } from "./fixtures/RevisionStep.aggregate.ts"

const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))

const makeClient = Layer.build(ReviewMemory).pipe(Effect.map((services) => Context.get(services, ReviewBatch)))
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

const lockTrace = S.Tuple([RecordVerdict, LockBatch, RecordVerdict])
const lockSchedule = lockTrace.make([record("x", 300), lock, record("x", 500)])
const sameSchedule = S.toEquivalence(lockTrace)
const decodeSchedule = S.decodeUnknownEffect(
  S.fromJsonString(lockTrace.check(S.makeFilter((steps) => sameSchedule(steps, lockSchedule)))),
  { onExcessProperty: "error" }
)
const encodeSchedule = S.encodeEffect(S.fromJsonString(S.Array(S.Union([RecordVerdict, LockBatch]))))

it.effect("returns the original verdict and lock receipts after locking and refuses changed retries", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const batch = ReviewBatch.ref("A")
    const verdictId = { commandId: "verdict-1" }
    const lockId = { commandId: "lock-1" }
    const recorded = yield* client.send(record("x", 300), verdictId)
    const locked = yield* client.send(lock, lockId)
    const before = yield* client.get(batch)
    expect(recorded.version).toBe(1)
    expect(locked.version).toBe(2)
    const replayedVerdict = yield* client.send(record("x", 300), verdictId)
    expect(replayedVerdict).toEqual(recorded)
    const replayedLock = yield* client.send(LockBatch.make({ batchId: "A", lockedAt: 400 }), lockId)
    expect(replayedLock).toEqual(locked)
    const changedVerdict = yield* Effect.flip(client.send(record("x", 301), verdictId))
    expect(changedVerdict).toMatchObject({
      _tag: "CommandIdReused",
      ...verdictId
    })
    const changed = LockBatch.make({ batchId: "A", lockedAt: 401 })
    const changedLock = yield* Effect.flip(client.send(changed, lockId))
    expect(changedLock).toMatchObject({ _tag: "CommandIdReused", ...lockId })
    const after = yield* client.get(batch)
    expect(after).toEqual(before)
  })
)

it.effect("replays the exact verdict, lock and refused verdict on a fresh ReviewBatch", ({ task }) =>
  Effect.gen(function* () {
    const trace = yield* encodeSchedule(lockSchedule)
    const commands = yield* decodeSchedule(trace)
    const [opening, locking, late] = commands
    const client = yield* makeClient
    const ref = ReviewBatch.ref("A")
    const recorded = yield* client.send(opening)
    expect(recorded.events).toEqual([VerdictRecorded.make({ judgment: judgment("x", 300), revision: 1 })])
    const locked = yield* client.send(locking)
    expect(locked.events).toEqual([BatchLocked.make({ judgment: judgment("x", 300), revision: 2, lockedAt: 400 })])
    const before = yield* client.get(ref)
    const result = yield* Effect.result(client.send(late))
    const after = yield* client.get(ref)
    Object.assign(task.meta, {
      lockReplay: {
        trace: yield* S.encodeEffect(lockTrace)(commands),
        outcome: R.match(result, {
          onFailure: (error) => error._tag,
          onSuccess: ({ events }) => A.map(events, (event) => event._tag)
        })
      }
    })
    expect(result).toEqual(R.fail(BatchAlreadyLocked.make({ batchId: "A", lockedAt: 400 })))
    expect(after).toEqual(before)
  })
)

it.effect("rejects a shortened, reordered or altered lock counterexample before replay", () =>
  Effect.gen(function* () {
    const [opening, locking, late] = lockSchedule
    for (const steps of [
      [opening, locking],
      [opening, late, locking],
      [locking, opening, late],
      [opening, locking, late, late],
      [late, locking, opening],
      [opening, locking, record("x", 500, "B")],
      [opening, locking, record("x", 501)]
    ]) {
      const trace = yield* encodeSchedule(steps)
      const result = yield* Effect.result(decodeSchedule(trace))
      expect(R.isFailure(result)).toBe(true)
    }
  })
)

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
    "proves revision maxima and safe allocation with one prior counter",
    ({ task }) =>
      Effect.gen(function* () {
        const source = new URL("./fixtures/RevisionStep.aggregate.ts", import.meta.url)
        const proof = yield* Prove.report(RevisionStep, { source })
        Object.assign(task.meta, { modelProof: proofResult(proof) })
        expect(Prove.proved(proof), Prove.render(proof)).toBe(true)
        expect(A.map(proof.transitions, (rule) => rule.name)).toEqual([
          "KeepsMaximum",
          "AllocatesSuccessor",
          "AppendsSelectedItem"
        ])
      }),
    60000
  )
  it.effect(
    "proves lock safety independently of the pure revision operations",
    ({ task }) =>
      Effect.gen(function* () {
        const source = new URL("../src/ReviewBatch/ReviewBatch.aggregate.ts", import.meta.url)
        const proof = yield* Prove.report(ReviewBatch, { source, opaque: [nextRevision, advance] })
        Object.assign(task.meta, { modelProof: proofResult(proof) })
        expect(Prove.proved(proof), Prove.render(proof)).toBe(true)
        expect(A.map(proof.invariants, (rule) => rule.name)).toEqual(["LockRequiresJudgment"])
        expect(A.map(proof.transitions, (rule) => rule.name)).toEqual(["NoWritesAfterLock"])
      }),
    60000
  )
  it.effect(
    nightly
      ? "checks locks and verdicts across five commands"
      : "reaches all outcomes except revision exhaustion from an empty sitting in three commands",
    ({ task }) =>
      Effect.gen(function* () {
        const source = new URL("../src/ReviewBatch/ReviewBatch.aggregate.ts", import.meta.url)
        const bounds = nightly ? { depth: 5, budget: 30000 } : { depth: 3, budget: 1000 }
        const report = yield* Explore.check(ReviewBatch, { source, ...bounds })
        expect(report.sequences).toBeGreaterThan(0)
        expect(report.truncated).toBe(false)
        Object.assign(task.meta, {
          modelSearch: {
            model: report.aggregate,
            engine: "Explore.check",
            ...bounds,
            complete: report.complete,
            sequences: report.sequences,
            states: report.states
          }
        })
        expect(report.complete).toBe(bounds.depth)
        expect(report.outcomes).toHaveLength(7)
        for (const outcome of report.outcomes)
          expect(outcome.story === undefined, outcome.tag).toBe(outcome.tag === "RevisionExhausted")
        expect(report.invariants).toHaveLength(2)
        for (const rule of report.invariants) expect(rule.states).toBeGreaterThan(0)
        expect(report.undecided).toEqual([])
        expect(report.disagreements).toEqual([])
        expect(report.unread).toEqual([])
      }),
    60000
  )
})

it.effect("refuses a revision beyond the legacy range without closing the batch or blocking another item", () =>
  Effect.gen(function* () {
    const client = yield* makeClient
    const batch = ReviewBatch.ref("A")
    const maximum = VerdictRecorded.make({ judgment: first.judgment, revision: 9007199254740991 })
    yield* client.import(batch, [maximum], { commandId: "limit" })
    const before = yield* client.get(batch)
    const refused = yield* Effect.flip(client.send(record("x", 500)))
    const lockRefused = yield* Effect.flip(client.send(lock))
    for (const error of [refused, lockRefused])
      expect(error).toMatchObject({ _tag: "RevisionExhausted", batchId: "A", itemId: "x" })
    const after = yield* client.get(batch)
    expect(after).toEqual(before)
    const other = yield* client.send(record("y", 600))
    expect(other.events).toEqual([VerdictRecorded.make({ judgment: judgment("y", 600), revision: 1 })])
  })
)

it.effect("one maximum per item survives larger histories without mutating earlier revisions", () =>
  Effect.sync(() => {
    const items = A.makeBy(128, (i) => ({ itemId: String(i), revision: i + 2 }))
    for (const item of items) {
      const selected = judgment(item.itemId, 300)
      const lower = advance({ revisions: items, row: { judgment: selected, revision: 1 } })
      const higher = advance({ revisions: lower, row: { judgment: selected, revision: item.revision + 1 } })
      expect(higher).toHaveLength(items.length)
      expect(nextRevision({ revisions: items, itemId: item.itemId })).toEqual(O.some(item.revision + 1))
      expect(nextRevision({ revisions: lower, itemId: item.itemId })).toEqual(O.some(item.revision + 1))
      expect(nextRevision({ revisions: higher, itemId: item.itemId })).toEqual(O.some(item.revision + 2))
      const retained = (entry: typeof item) => entry.itemId !== item.itemId
      expect(A.filter(higher, retained)).toEqual(A.filter(items, retained))
    }
  })
)
