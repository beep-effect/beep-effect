import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Result"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { Line } from "@beep/jsonl/Line"
import { ReviewBatchEvent, planVerdictImport } from "@beep/review-domain"

import { decodeLegacyVerdict } from "./LegacyVerdict.adapter.ts"
import { VerdictImportMismatch, VerdictSegment } from "./VerdictImport.host.ts"

const { offset, end, source } = VerdictSegment.fields
const Row = S.Struct({ offset, end, event: ReviewBatchEvent })
const decode = S.decodeUnknownEffect(source)

const verifiedRows = Effect.fn("ReviewHost.verifiedRows")(function* (frozen: Uint8Array) {
  const rows = A.empty<typeof Row.Type>()
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(frozen),
    catch: () => VerdictImportMismatch.make({ ordinal: 1, reason: "InvalidUtf8" })
  })
  for (const line of Line.split(text)) {
    if (!line.terminated) return yield* VerdictImportMismatch.make({ ordinal: rows.length + 1, reason: "InvalidRange" })
    if (Line.isBlank(line)) continue
    const event = decodeLegacyVerdict(line)
    if (O.isNone(event)) return yield* VerdictImportMismatch.make({ ordinal: rows.length + 1, reason: "InvalidRow" })
    rows.push({ offset: line.offset, end: line.end, event: event.value })
  }
  return rows
})

/**
 * Bind a snapshot to its verified bytes and reconcile every sitting before import.
 *
 * **Details**
 *
 * Supply the frozen source identity, size and SHA-256 digest. Each range includes its line terminator. Only judgments and
 * locks consume import ordinals. No writes occur while planning.
 *
 * **Example** (Prepare a snapshot)
 *
 * ```ts
 * import { prepareVerdictSegments } from "@beep/review-host"
 *
 * const prepare = (snapshot: unknown, bytes: Uint8Array) => prepareVerdictSegments(snapshot, bytes)
 * ```
 *
 * @category migration
 */
export const prepareVerdictSegments = Effect.fn("ReviewHost.prepareVerdictSegments")(function* (
  snapshot: unknown,
  bytes: Uint8Array
) {
  const frozen = new Uint8Array(bytes)
  const input = yield* decode(snapshot)
  const digest = yield* Digest.Digest
  const sha256 = yield* digest.digestHex(Digest.sha256, frozen)
  if (input.size !== frozen.length || input.sha256 !== sha256)
    return yield* VerdictImportMismatch.make({ ordinal: 1, reason: "BytesChanged" })
  const rows = yield* verifiedRows(frozen)
  // hazard: Sorting by recordedAt moves late judgments ahead of earlier appends and changes their import ordinals.
  const plan = planVerdictImport(A.map(rows, (row) => row.event))
  if (R.isFailure(plan)) return yield* Effect.fail(plan.failure)
  return yield* Effect.forEach(
    plan.success,
    (step, index) => {
      const row = A.getUnsafe(rows, index)
      return Effect.map(digest.digestHex(Digest.sha256, frozen.subarray(row.offset, row.end)), (hash) =>
        VerdictSegment.make({ ...step, source: input, offset: row.offset, end: row.end, sha256: hash })
      )
    },
    { concurrency: 1 }
  )
})
