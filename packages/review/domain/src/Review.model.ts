import * as Domain from "@alchemy.run/domain"

import { ReviewBatch } from "./ReviewBatch/ReviewBatch.aggregate.ts"

/** Host Review batch decisions on the selected Alchemy platform.
 * @category models
 */
export class Review extends Domain.Model("Review", { aggregates: [ReviewBatch] }) {}
