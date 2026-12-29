import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as R from "effect/Result"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { Line } from "@beep/jsonl/Line"
import type { LineSlice } from "@beep/jsonl/LineSlice"
import { ReviewBatchEvent, planVerdictImport } from "@beep/review-domain"

import { VerdictImportMismatch, VerdictSegment } from "./VerdictImport.host.ts"

const { offset, end, source } = VerdictSegment.fields
const Frame = S.TaggedUnion({
  Blank: { offset, end },
  Verdict: { offset, end, event: ReviewBatchEvent }
})
const matchesFrame = (line: LineSlice | undefined, frame: typeof Frame.Type) =>
  line !== undefined &&
  line.terminated &&
  line.offset === frame.offset &&
  line.end === frame.end &&
  Line.isBlank(line) === (frame._tag === "Blank")

const decode = S.decodeUnknownEffect(S.toType(S.Struct({ source, frames: S.Array(Frame) })))

const verifiedRows = Effect.fn("ReviewHost.verifiedRows")(function* (
  frames: ReadonlyArray<typeof Frame.Type>,
  frozen: Uint8Array
) {
  const rows = A.empty<typeof Frame.cases.Verdict.Type>()
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(frozen),
    catch: () => VerdictImportMismatch.make({ ordinal: 1, reason: "InvalidUtf8" })
  })
  const lines = Line.split(text)
  for (const [index, frame] of frames.entries()) {
    if (!matchesFrame(lines[index], frame))
      return yield* VerdictImportMismatch.make({ ordinal: rows.length + 1, reason: "InvalidRange" })
    if (frame._tag === "Verdict") rows.push(frame)
  }
  if (lines.length !== frames.length)
    return yield* VerdictImportMismatch.make({ ordinal: rows.length + 1, reason: "InvalidRange" })
  return rows
})

/**
 * Bind a decoded snapshot to its verified bytes and reconcile every sitting before import.
 *
 * **Details**
 *
 * Supply the complete output of the trusted row decoder, including blank
 * frames. A frame range includes its line terminator. Only judgments and
 * locks consume import ordinals. No writes occur while planning.
 *
 * **Example** (Prepare a decoded snapshot)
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
  if (input.source.size !== frozen.length || input.source.sha256 !== sha256)
    return yield* VerdictImportMismatch.make({ ordinal: 1, reason: "BytesChanged" })
  const rows = yield* verifiedRows(input.frames, frozen)
  const plan = planVerdictImport(A.map(rows, (row) => row.event))
  if (R.isFailure(plan)) return yield* Effect.fail(plan.failure)
  return yield* Effect.forEach(
    plan.success,
    (step, index) => {
      const row = A.getUnsafe(rows, index)
      return Effect.map(digest.digestHex(Digest.sha256, frozen.subarray(row.offset, row.end)), (hash) =>
        VerdictSegment.make({ ...step, source: input.source, offset: row.offset, end: row.end, sha256: hash })
      )
    },
    { concurrency: 1 }
  )
})
