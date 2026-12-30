import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Digest from "effect/crypto/Digest"

import { Judgment, RecordVerdict } from "@beep/review-domain"

const bytes = new TextEncoder().encode('{"batchId":"A","itemId":"x","verdict":"right","revision":7,"recordedAt":200}\n')

export const frozen = Effect.gen(function* () {
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, bytes)
  return { source: { identity: "synthetic", size: bytes.length, sha256 }, bytes }
})

export const action = RecordVerdict.make({
  judgment: Judgment.make({ batchId: "A", itemId: "x", verdict: "withdrawn", recordedAt: 200, note: O.none() })
})
