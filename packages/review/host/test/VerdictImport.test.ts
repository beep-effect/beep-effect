import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { BatchLocked, Judgment, ReviewBatch, ReviewMemory, VerdictRecorded } from "@beep/review-domain"
import { VerdictSegment, importVerdictSegment, prepareVerdictSegments } from "@beep/review-host"

const bytes = new TextEncoder().encode("synthetic row\n")
const event = (itemId: string) =>
  VerdictRecorded.make({
    judgment: Judgment.make({ itemId, batchId: "A", recordedAt: 100, note: O.none(), verdict: "right" }),
    revision: 1
  })
const fixture = Effect.gen(function* () {
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  return VerdictSegment.make({
    source: { identity: "snapshot", size: bytes.length, sha256 },
    offset: 0,
    end: bytes.length,
    sha256,
    ordinal: 1,
    expectedVersion: 0,
    event: event("first")
  })
})

it.layer(Layer.merge(ReviewMemory, Digest.layerWebCrypto))("Frozen import", (it) => {
  it.effect("rejects changed input before committing and compares the receipt on every retry", () =>
    Effect.gen(function* () {
      const planned = yield* fixture
      const changed = VerdictSegment.make({ ...planned, event: event("other") })
      const moved = VerdictSegment.make({ ...planned, source: { ...planned.source, identity: "replacement" } })
      for (const observed of [changed, moved]) {
        const failure = yield* Effect.flip(importVerdictSegment(planned, observed, bytes))
        expect(failure).toMatchObject({ _tag: "VerdictImportMismatch", reason: "PlanChanged", ordinal: 1 })
      }
      const short = yield* Effect.flip(importVerdictSegment(planned, planned, bytes.slice(1)))
      expect(short).toMatchObject({ reason: "InvalidRange" })
      const altered = yield* Effect.flip(importVerdictSegment(planned, planned, new Uint8Array(bytes.length)))
      expect(altered).toMatchObject({ reason: "BytesChanged" })
      const before = yield* ReviewBatch
      const empty = yield* before.get(ReviewBatch.ref("A"))
      expect(empty.revisions).toEqual([])
      const first = yield* importVerdictSegment(planned, planned, bytes)
      expect(first.version).toBe(1)
      const repeat = yield* importVerdictSegment(planned, planned, bytes)
      expect(repeat.events).toEqual([planned.event])
      const stale = yield* Effect.flip(importVerdictSegment(changed, changed, bytes))
      expect(stale).toMatchObject({ reason: "ReceiptChanged" })
      const client = yield* ReviewBatch
      const state = yield* client.get(ReviewBatch.ref("A"))
      expect(state.revisions).toEqual([{ itemId: "first", revision: 1 }])
    })
  )
})

it.layer(Layer.merge(ReviewMemory, Digest.layerWebCrypto))("Lock replay", (it) => {
  it.effect("imports a lock at its own offset and rejects a version mismatch on retry", () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest
      const sourceBytes = new TextEncoder().encode("one\ntwo\n")
      const source = {
        identity: "two rows",
        size: sourceBytes.length,
        sha256: yield* digest.digestHex(Digest.sha256, sourceBytes)
      }
      const firstBytes = sourceBytes.slice(0, 4)
      const lockBytes = sourceBytes.slice(4)
      const first = event("item")
      const frames = [
        { _tag: "Verdict", offset: 0, end: 4, event: first },
        {
          _tag: "Verdict",
          offset: 4,
          end: 8,
          event: BatchLocked.make({ judgment: first.judgment, revision: 2, lockedAt: 200 })
        }
      ]
      const steps = yield* prepareVerdictSegments({ source, frames }, sourceBytes)
      expect(steps).toHaveLength(2)
      const row = A.getUnsafe(steps, 0)
      const lock = A.getUnsafe(steps, 1)
      yield* importVerdictSegment(row, row, firstBytes)
      const receipt = yield* importVerdictSegment(lock, lock, lockBytes)
      expect(receipt.events).toEqual([lock.event])
      const wrong = VerdictSegment.make({ ...lock, expectedVersion: 0 })
      const failure = yield* Effect.flip(importVerdictSegment(wrong, wrong, lockBytes))
      expect(failure).toMatchObject({ reason: "ReceiptChanged", ordinal: 2 })
      const client = yield* ReviewBatch
      const state = yield* client.get(ReviewBatch.ref("A"))
      expect(state.lockedAt).toEqual(O.some(200))
    })
  )
})

it.layer(Digest.layerWebCrypto)("Snapshot preflight", (it) => {
  it.effect("binds UTF-8 ranges and blank lines before reconciling the entire history", () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest
      const input = new TextEncoder().encode("é\r\n\nend\n")
      const source = { identity: "copy", size: input.length, sha256: yield* digest.digestHex(Digest.sha256, input) }
      const first = { _tag: "Verdict", offset: 0, end: 4, event: event("one") }
      const blank = { _tag: "Blank", offset: 4, end: 5 }
      const last = { _tag: "Verdict", offset: 5, end: 9, event: event("two") }
      const frames = [first, blank, last]
      const plan = yield* prepareVerdictSegments({ source, frames }, input)
      expect(A.map(plan, (step) => [step.ordinal, step.expectedVersion, step.offset, step.end])).toEqual([
        [1, 0, 0, 4],
        [2, 1, 5, 9]
      ])
      for (const invalid of [
        [first, blank],
        [first, last],
        [{ ...first, _tag: "Blank" }, blank, last],
        [first, blank, { ...last, offset: 4 }],
        [...frames, last]
      ]) {
        const failure = yield* Effect.flip(prepareVerdictSegments({ source, frames: invalid }, input))
        expect(failure).toMatchObject({ reason: "InvalidRange" })
      }
      const changed = yield* Effect.flip(prepareVerdictSegments({ source, frames }, new Uint8Array(input.length)))
      expect(changed).toMatchObject({ reason: "BytesChanged" })
      const bad = { ...last, event: BatchLocked.make({ judgment: last.event.judgment, revision: 2, lockedAt: 200 }) }
      const inconsistent = yield* Effect.flip(prepareVerdictSegments({ source, frames: [first, blank, bad] }, input))
      expect(inconsistent).toMatchObject({ ordinal: 2, problem: { _tag: "ChangedJudgment" } })
    })
  )
  it.effect("rejects invalid UTF-8 even when the snapshot digest matches", () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest
      const input = new Uint8Array([255, 10])
      const source = { identity: "invalid", size: 2, sha256: yield* digest.digestHex(Digest.sha256, input) }
      const failure = yield* Effect.flip(prepareVerdictSegments({ source, frames: [] }, input))
      expect(failure).toMatchObject({ reason: "InvalidUtf8" })
    })
  )
})
