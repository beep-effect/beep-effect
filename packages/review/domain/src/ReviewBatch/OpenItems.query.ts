import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { LatestVerdicts } from "./LatestVerdicts.projection.ts"
import { VerdictRows } from "./VerdictRows.port.ts"

const Candidate = S.Struct({
  itemId: S.NonEmptyString,
  kind: S.Literals(["kg-answer", "claim-finding", "oa-analysis", "drawing", "classification", "draft-text", "question"])
})

/** Return open candidates in caller order after any requested judgment receipt.
 * @category queries
 */
export class OpenItems extends Domain.Query("OpenItems", {
  input: { items: S.Array(Candidate) },
  success: S.Array(Candidate),
  waitsFor: [LatestVerdicts]
}) {}

/** Questions have their own queue. Partial and withdrawn judgments reopen items.
 * @category layers
 */
export const OpenItemsLive = OpenItems.toLayer(
  Effect.gen(function* () {
    const rows = yield* VerdictRows
    return ({ items }) =>
      Effect.map(rows.latest, (latest) =>
        A.filter(
          items,
          (item) =>
            item.kind !== "question" &&
            !O.exists(
              HashMap.get(latest, item.itemId),
              ({ judgment }) => judgment.verdict === "right" || judgment.verdict === "wrong"
            )
        )
      )
  })
)
