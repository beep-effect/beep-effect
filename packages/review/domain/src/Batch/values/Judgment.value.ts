import * as S from "effect/Schema"

/** A sitting identifier retains the legacy trimmed string encoding.
 * @category values
 */
export const BatchId = S.NonEmptyString.check(S.isTrimmed())

/** A judgment retains its original time when the batch closes.
 * @category values
 */
export const Judgment = S.Struct({
  itemId: S.NonEmptyString,
  batchId: BatchId,
  verdict: S.Literals(["right", "wrong", "partly", "withdrawn"]),
  note: S.OptionFromOptionalKey(S.NonEmptyString),
  recordedAt: S.DateTimeUtcFromMillis
})
