import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { Line } from "@beep/jsonl/Line"
import type { ReviewBatchEvent } from "@beep/review-domain"
import { BatchLocked, Judgment, VerdictRecorded } from "@beep/review-domain"
import { NumberedJudgment } from "@beep/review-domain/ReviewBatch/ReviewBatch.state"

const LegacyRow = S.fromJsonString(
  S.Struct({
    ...Judgment.fields,
    revision: NumberedJudgment.fields.revision,
    lockedAt: S.OptionFromOptionalKey(Judgment.fields.recordedAt)
  })
)
const decode = S.decodeOption(LegacyRow)
const encode = S.encodeEffect(LegacyRow)

/** Decode a legacy judgment or lock, allowing a byte order mark only at file start.
 *
 * **Example** (Reject an incomplete row)
 *
 * ```ts
 * import { decodeLegacyVerdict } from "@beep/review-host/LegacyVerdict.adapter"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(decodeLegacyVerdict({text:"{}",offset:0}))) // true
 * ```
 *
 * @category migration
 */
export const decodeLegacyVerdict = ({
  text,
  offset
}: {
  readonly text: string
  readonly offset: number
}): O.Option<typeof ReviewBatchEvent.Type> =>
  O.map(decode(offset === 0 ? Str.replace(text, /^\uFEFF/u, "") : text), ({ revision, lockedAt, ...judgment }) =>
    O.isSome(lockedAt)
      ? BatchLocked.make({ judgment, revision, lockedAt: lockedAt.value })
      : VerdictRecorded.make({ judgment, revision })
  )

const split = O.liftThrowable((bytes: Uint8Array) =>
  Line.split(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes))
)

/** Read exactly one terminated fact from a physical segment.
 *
 * **Example** (Reject an empty segment)
 *
 * ```ts
 * import { readLegacySegment } from "@beep/review-host/LegacyVerdict.adapter"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(readLegacySegment({bytes:new Uint8Array(),offset:0}))) // true
 * ```
 *
 * @category migration
 */
export const readLegacySegment = ({ bytes, offset }: { readonly bytes: Uint8Array; readonly offset: number }) =>
  O.flatMap(split(bytes), (lines) => {
    const [line] = lines
    return lines.length === 1 && line !== undefined && line.terminated
      ? decodeLegacyVerdict({ text: line.text, offset })
      : O.none()
  })

/** Encode a committed fact as one legacy row without a line terminator.
 *
 * **Example** (Encode a historical event)
 *
 * ```ts
 * import { encodeLegacyVerdict } from "@beep/review-host"
 * import type { ReviewBatchEvent } from "@beep/review-domain"
 *
 * const exportRow = (event: typeof ReviewBatchEvent.Type) => encodeLegacyVerdict(event)
 * ```
 *
 * @category migration
 */
export const encodeLegacyVerdict = (event: typeof ReviewBatchEvent.Type) =>
  encode({
    ...event.judgment,
    revision: event.revision,
    lockedAt: event._tag === "BatchLocked" ? O.some(event.lockedAt) : O.none()
  })
