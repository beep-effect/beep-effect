import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { BatchLocked, Judgment, ReviewBatch, ReviewMemory, VerdictRecorded } from "@beep/review-domain"
import { VerdictSegment, encodeLegacyVerdict, importVerdictSegment, prepareVerdictSegments } from "@beep/review-host"

const line = '{"itemId":"first","batchId":"A","revision":1,"recordedAt":100,"verdict":"right"}'
const encoder = new TextEncoder()
const bytes = encoder.encode(`${line}\n`)
const snapshot = Effect.fn("test.snapshot")(function* (input: Uint8Array) {
  const digest = yield* Digest.Digest
  return { identity: "snapshot", size: input.length, sha256: yield* digest.digestHex(Digest.sha256, input) }
})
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
      const mismatch = yield* Effect.flip(importVerdictSegment(changed, changed, bytes))
      expect(mismatch).toMatchObject({ reason: "InvalidRow" })
      for (const invalid of [encoder.encode(line), encoder.encode(`${line}\n\n`), new Uint8Array([255, 10])]) {
        const info = yield* snapshot(invalid)
        const segment = VerdictSegment.make({ ...planned, source: info, sha256: info.sha256, end: info.size })
        const failure = yield* Effect.flip(importVerdictSegment(segment, segment, invalid))
        expect(failure).toMatchObject({ reason: "InvalidRow" })
      }
      const before = yield* ReviewBatch
      const empty = yield* before.get(ReviewBatch.ref("A"))
      expect(empty.revisions).toEqual([])
      const first = yield* importVerdictSegment(planned, planned, bytes)
      expect(first.version).toBe(1)
      const repeat = yield* importVerdictSegment(planned, planned, bytes)
      expect(repeat.events).toEqual([planned.event])
      const other = yield* encodeLegacyVerdict(changed.event)
      const otherBytes = encoder.encode(`${other}\n`)
      const source = yield* snapshot(otherBytes)
      const replacement = VerdictSegment.make({ ...changed, source, sha256: source.sha256, end: source.size })
      const stale = yield* Effect.flip(importVerdictSegment(replacement, replacement, otherBytes))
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
      const locked = BatchLocked.make({ judgment: event("first").judgment, revision: 2, lockedAt: 200 })
      const encoded = yield* encodeLegacyVerdict(locked)
      const lockBytes = encoder.encode(`${encoded}\n`)
      const sourceBytes = encoder.encode(`${line}\n${encoded}\n`)
      const source = yield* snapshot(sourceBytes)
      const steps = yield* prepareVerdictSegments(source, sourceBytes)
      expect(steps).toHaveLength(2)
      const row = A.getUnsafe(steps, 0)
      const lock = A.getUnsafe(steps, 1)
      expect(lock.event).toEqual(locked)
      yield* importVerdictSegment(row, row, bytes)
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
      const prefix =
        '\uFEFF{"itemId":"one","batchId":"A","revision":1,"recordedAt":100,"note":"é","verdict":"right"}\r\n'
      const end = encoder.encode(prefix).length
      const input = encoder.encode(`${prefix}\n${line}\n`)
      const source = yield* snapshot(input)
      const plan = yield* prepareVerdictSegments(source, input)
      expect(A.map(plan, (step) => [step.ordinal, step.expectedVersion, step.offset, step.end])).toEqual([
        [1, 0, 0, end],
        [2, 1, end + 1, input.length]
      ])
      const first = A.getUnsafe(plan, 0)
      expect(first.event.judgment.note).toEqual(O.some("é"))
      const encoded = yield* encodeLegacyVerdict(first.event)
      const copy = encoder.encode(`${encoded}\n`)
      const metadata = yield* snapshot(copy)
      const again = yield* prepareVerdictSegments(metadata, copy)
      expect(A.getUnsafe(again, 0).event).toEqual(first.event)
      for (const suffix of [line, "{}\n", `\uFEFF${line}\n`]) {
        const invalid = encoder.encode(prefix + suffix)
        const info = yield* snapshot(invalid)
        const failure = yield* Effect.flip(prepareVerdictSegments(info, invalid))
        expect(failure).toMatchObject({ ordinal: 2, reason: suffix === line ? "InvalidRange" : "InvalidRow" })
      }
      const changed = yield* Effect.flip(prepareVerdictSegments(source, new Uint8Array(input.length)))
      expect(changed).toMatchObject({ reason: "BytesChanged" })
      const resized = yield* Effect.flip(prepareVerdictSegments({ ...source, size: 0 }, input))
      expect(resized).toMatchObject({ reason: "BytesChanged" })
      const bad = yield* encodeLegacyVerdict(
        BatchLocked.make({ judgment: event("first").judgment, revision: 2, lockedAt: 200 })
      )
      const history = encoder.encode(`${prefix}${bad}\n`)
      const info = yield* snapshot(history)
      const inconsistent = yield* Effect.flip(prepareVerdictSegments(info, history))
      expect(inconsistent).toMatchObject({ ordinal: 2, problem: { _tag: "ChangedJudgment" } })
    })
  )
  it.effect("rejects invalid UTF-8 even when the snapshot digest matches", () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest
      const input = new Uint8Array([255, 10])
      const source = { identity: "invalid", size: 2, sha256: yield* digest.digestHex(Digest.sha256, input) }
      const failure = yield* Effect.flip(prepareVerdictSegments(source, input))
      expect(failure).toMatchObject({ reason: "InvalidUtf8" })
    })
  )
})
