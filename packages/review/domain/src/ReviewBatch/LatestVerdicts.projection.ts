import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { ReviewBatch } from "./ReviewBatch.aggregate.ts"
import { PositionedVerdict, VerdictRows } from "./VerdictRows.port.ts"
import * as VerdictRecorded from "./events/VerdictRecorded.event.ts"

/** Order judgments across sittings on one key. Lock copies never enter the index.
 * @category projections
 */
export class LatestVerdicts extends Domain.Projection("LatestVerdicts", {
  from: [ReviewBatch],
  key: S.String,
  keyOf: { ReviewBatch: () => "judgments" },
  on: [VerdictRecorded.Event]
}) {}

/** Retain the original projection position when a delivery is retried.
 * @category layers
 */
export const LatestVerdictsLive = LatestVerdicts.toLayer(
  Effect.gen(function* () {
    const rows = yield* VerdictRows
    return (batch) =>
      rows.applyBatch(
        A.map(batch, ({ event, position }) =>
          PositionedVerdict.make({
            judgment: event.judgment,
            revision: event.revision,
            position
          })
        )
      )
  })
)
