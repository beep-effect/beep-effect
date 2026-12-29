import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { LatestVerdicts } from "./LatestVerdicts.projection.ts"
import { PositionedVerdict, VerdictRows } from "./VerdictRows.port.ts"

/** Read the latest judgment for each item after the requested receipts.
 * @category queries
 */
export class LatestByItem extends Domain.Query("LatestByItem", {
  input: {},
  success: S.HashMap(S.NonEmptyString, PositionedVerdict),
  waitsFor: [LatestVerdicts]
}) {}

/** Read the same projection as the open queue, including withdrawn judgments.
 * @category layers
 */
export const LatestByItemLive = LatestByItem.toLayer(
  Effect.gen(function* () {
    const rows = yield* VerdictRows
    return () => rows.latest
  })
)
