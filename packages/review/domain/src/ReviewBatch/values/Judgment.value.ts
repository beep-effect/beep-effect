import * as S from "effect/Schema"

/** A sitting identifier retains the legacy trimmed string encoding.
 * @category values
 */
export const BatchId = S.NonEmptyString.check(S.isTrimmed())

/** UTC epoch milliseconds within the range accepted by the legacy date decoder.
 * @category values
 */
export const EpochMillis = S.Int.check(S.isBetween({ minimum: -8640000000000000, maximum: 8640000000000000 }))

/** A judgment retains its original time when the batch closes.
 * @category values
 */
export const Judgment = S.Struct({
  itemId: S.NonEmptyString,
  batchId: BatchId,
  verdict: S.Literals(["right", "wrong", "partly", "withdrawn"]),
  note: S.OptionFromOptionalKey(S.NonEmptyString),
  recordedAt: EpochMillis
})
