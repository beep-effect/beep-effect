import * as S from "effect/Schema"

const replayVerdict = (recordedAt: 300 | 500) =>
  S.TaggedStruct("RecordVerdict", {
    judgment: S.Struct({
      batchId: S.Literal("A"),
      itemId: S.Literal("x"),
      verdict: S.Literal("right"),
      note: S.Literal("x"),
      recordedAt: S.Literal(recordedAt)
    })
  })

/**
 * The exact command schedule and forbidden outcome shared by the nightly verifier and the merge reader.
 *
 * **Example** (Reject a trace without commands)
 *
 * ```ts
 * import { ForbiddenWrite } from "@beep/repo-cli/test/SharedInternals"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ForbiddenWrite)({ trace: [], outcome: ["VerdictRecorded"] })) // false
 * ```
 *
 * @category schemas
 */
export const ForbiddenWrite = S.Struct({
  trace: S.Tuple([
    replayVerdict(300),
    S.TaggedStruct("LockBatch", { batchId: S.Literal("A"), lockedAt: S.Literal(400) }),
    replayVerdict(500)
  ]),
  outcome: S.Tuple([S.Literal("VerdictRecorded")])
})
