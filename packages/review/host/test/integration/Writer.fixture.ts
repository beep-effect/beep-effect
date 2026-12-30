import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { Judgment, RecordVerdict } from "@beep/review-domain"

const first = '{"batchId":"A","itemId":"x","verdict":"right","revision":7,"recordedAt":200}\n'
const second = '{"batchId":"A","itemId":"x","verdict":"withdrawn","revision":8,"recordedAt":200}\n'

const snapshot = Effect.fn("test.snapshot")(function* (text: string) {
  const bytes = new TextEncoder().encode(text)
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  return { source: { identity: "synthetic", size: bytes.length, sha256 }, bytes }
})

export const frozen = snapshot(first)
export const twoRows = snapshot(first + second)

export const action = RecordVerdict.make({
  judgment: Judgment.make({ batchId: "A", itemId: "x", verdict: "withdrawn", recordedAt: 200, note: O.none() })
})
