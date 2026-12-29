import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as HashMap from "effect/HashMap"
import * as S from "effect/Schema"

import { NumberedJudgment } from "./ReviewBatch.state.ts"

/** A judgment and its position in the single projection log across all sittings.
 * @category values
 */
export const PositionedVerdict = S.Struct({
  ...NumberedJudgment.fields,
  position: S.Int.check(S.isGreaterThan(0))
})

type Row = typeof PositionedVerdict.Type

/** Apply each delivery atomically and read the latest judgment for each item.
 * @category ports
 */
export class VerdictRows extends Context.Service<
  VerdictRows,
  {
    readonly applyBatch: (rows: ReadonlyArray<Row>) => Effect.Effect<void>
    readonly latest: Effect.Effect<HashMap.HashMap<string, Row>>
  }
>()("@beep/review-domain/ReviewBatch/VerdictRows.port/VerdictRows") {}
