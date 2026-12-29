import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { BatchLocked, Judgment, ReviewBatch, ReviewMemory, VerdictRecorded } from "@beep/review-domain"
import { VerdictSegment, importVerdictSegment } from "@beep/review-host"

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
      const firstHash = yield* digest.digestHex(Digest.sha256, firstBytes)
      const lockHash = yield* digest.digestHex(Digest.sha256, lockBytes)
      const row = VerdictSegment.make({
        source,
        offset: 0,
        end: 4,
        sha256: firstHash,
        ordinal: 1,
        expectedVersion: 0,
        event: first
      })
      const lock = VerdictSegment.make({
        source,
        offset: 4,
        end: 8,
        sha256: lockHash,
        ordinal: 2,
        expectedVersion: 1,
        event: BatchLocked.make({ judgment: first.judgment, revision: 2, lockedAt: 200 })
      })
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
