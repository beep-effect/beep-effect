import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { streamOf } from "@alchemy.run/domain/Aggregate"

import { ReviewBatch, ReviewBatchEvent } from "@beep/review-domain"

import { readLegacySegment } from "./LegacyVerdict.adapter.ts"

const Count = S.Int.check(S.isGreaterThanOrEqualTo(0))
const Ordinal = S.Int.check(S.isGreaterThan(0))
const Sha256 = S.String.check(S.isPattern(/^[a-f0-9]{64}$/))

/** One reconciled fact bound to a byte range of a frozen source and its destination version.
 *
 * **Example** (Reject an incomplete plan)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { VerdictSegment } from "@beep/review-host"
 *
 * const incomplete = S.is(VerdictSegment)({ ordinal: 1 })
 * console.log(incomplete) // false
 * ```
 *
 * @category migration
 */
export const VerdictSegment = S.Struct({
  source: S.Struct({ identity: S.NonEmptyString, size: Count, sha256: Sha256 }),
  offset: Count,
  end: Ordinal,
  sha256: Sha256,
  ordinal: Ordinal,
  expectedVersion: Count,
  event: ReviewBatchEvent
})

const sameSegment = S.toEquivalence(VerdictSegment)
const sameEvents = S.toEquivalence(S.Array(ReviewBatchEvent))

/** A mismatch stops replay without exposing judgment content in diagnostics.
 *
 * **Example** (Identify a changed segment)
 *
 * ```ts
 * import { VerdictImportMismatch } from "@beep/review-host"
 *
 * const mismatch = VerdictImportMismatch.make({ ordinal: 3, reason: "BytesChanged" })
 * console.log(mismatch.ordinal) // 3
 * ```
 *
 * @category errors
 */
export class VerdictImportMismatch extends S.TaggedError<VerdictImportMismatch, { readonly brand: unique symbol }>()(
  "VerdictImportMismatch",
  {
    ordinal: Ordinal,
    reason: S.Literals([
      "PlanChanged",
      "InvalidRange",
      "InvalidUtf8",
      "InvalidRow",
      "CheckpointChanged",
      "NestedTransaction",
      "BytesChanged",
      "ReceiptChanged"
    ])
  }
) {}

/**
 * Import one fact only when the observed segment agrees with the frozen plan.
 *
 * **Details**
 *
 * Supply the exact bytes of the half-open range and metadata from a newly
 * verified source snapshot. The caller persists the plan before the first write.
 *
 * **Gotchas**
 *
 * A receipt mismatch can follow a committed write. Quarantine the destination
 * and reconcile before proceeding. Never retry under a fresh ID.
 *
 * **Example** (Prepare a checked retry)
 *
 * ```ts
 * import { importVerdictSegment, VerdictSegment } from "@beep/review-host"
 *
 * const retry = (planned: typeof VerdictSegment.Type, observed: typeof VerdictSegment.Type, bytes: Uint8Array) =>
 *   importVerdictSegment(planned, observed, bytes)
 * ```
 *
 * @category migration
 */
export const importVerdictSegment = Effect.fn("ReviewHost.importVerdictSegment")(function* (
  planned: typeof VerdictSegment.Type,
  observed: typeof VerdictSegment.Type,
  bytes: Uint8Array
) {
  const { ordinal, offset, end, event, expectedVersion } = planned
  if (!sameSegment(planned, observed)) return yield* VerdictImportMismatch.make({ ordinal, reason: "PlanChanged" })
  if (end > planned.source.size || end <= offset || end - offset !== bytes.byteLength)
    return yield* VerdictImportMismatch.make({ ordinal, reason: "InvalidRange" })
  const digest = yield* Digest.Digest
  const frozen = new Uint8Array(bytes)
  const actual = yield* digest.digestHex(Digest.sha256, frozen)
  if (actual !== planned.sha256) return yield* VerdictImportMismatch.make({ ordinal, reason: "BytesChanged" })
  if (!O.exists(readLegacySegment({ bytes: frozen, offset }), (row) => sameEvents([row], [event])))
    return yield* VerdictImportMismatch.make({ ordinal, reason: "InvalidRow" })
  const client = yield* ReviewBatch
  const target = ReviewBatch.ref(event.judgment.batchId)
  const receipt = yield* client.import(target, [event], { commandId: `review-import:${ordinal}`, expectedVersion })
  if (
    receipt.stream !== streamOf(target) ||
    receipt.version !== expectedVersion + 1 ||
    !sameEvents(receipt.events, [event])
  )
    return yield* VerdictImportMismatch.make({ ordinal, reason: "ReceiptChanged" })
  return receipt
})
