import * as Layer from "effect/Layer"

import * as Domain from "@alchemy.run/domain"

import { LatestVerdicts, LatestVerdictsLive } from "./ReviewBatch/LatestVerdicts.projection.ts"
import { OpenItems, OpenItemsLive } from "./ReviewBatch/OpenItems.query.ts"
import { ReviewBatch } from "./ReviewBatch/ReviewBatch.aggregate.ts"
import { VerdictRowsMemory } from "./ReviewBatch/VerdictRows.memory.ts"

/** Host Review batch decisions on the selected Alchemy platform.
 * @category models
 */
export class Review extends Domain.Model("Review", {
  aggregates: [ReviewBatch],
  projections: [LatestVerdicts],
  queries: [OpenItems]
}) {}

/** Share one in-memory verdict index between the projection and query.
 * @category layers
 */
export const ReviewMemory = Review.layer(
  Layer.merge(LatestVerdictsLive, OpenItemsLive).pipe(Layer.provide(VerdictRowsMemory))
).pipe(Layer.provide(Domain.InMemory))
