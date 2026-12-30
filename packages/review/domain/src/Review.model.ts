import * as Layer from "effect/Layer"

import * as Domain from "@alchemy.run/domain"

import { CurrentAnswers, CurrentAnswersLive } from "./Question/CurrentAnswers.query.ts"
import { Question } from "./Question/Question.aggregate.ts"
import { QuestionsDue, QuestionsDueLive } from "./Question/QuestionsDue.query.ts"
import { LatestByItem, LatestByItemLive } from "./ReviewBatch/LatestByItem.query.ts"
import { LatestVerdicts, LatestVerdictsLive } from "./ReviewBatch/LatestVerdicts.projection.ts"
import { OpenItems, OpenItemsLive } from "./ReviewBatch/OpenItems.query.ts"
import { ReviewBatch } from "./ReviewBatch/ReviewBatch.aggregate.ts"
import { VerdictRowsMemory } from "./ReviewBatch/VerdictRows.memory.ts"

/** Host Review batch and question decisions on the selected Alchemy platform.
 * @category models
 */
export class Review extends Domain.Model("Review", {
  aggregates: [ReviewBatch, Question],
  projections: [LatestVerdicts],
  queries: [OpenItems, LatestByItem, CurrentAnswers, QuestionsDue]
}) {}

/** Share one in-memory verdict index between the projection and query.
 * @category layers
 */
export const ReviewLive = Review.layer(
  Layer.mergeAll(LatestVerdictsLive, OpenItemsLive, LatestByItemLive, CurrentAnswersLive, QuestionsDueLive).pipe(
    Layer.provide(VerdictRowsMemory)
  )
)

/** Deliver Review events in the background on an isolated in-memory platform.
 * @category layers
 */
export const ReviewMemory = ReviewLive.pipe(Layer.provide(Domain.InMemory))
