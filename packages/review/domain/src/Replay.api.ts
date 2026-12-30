import * as Domain from "@alchemy.run/domain"

import { Review } from "./Review.model.ts"

/** Read open items to check a journal replay receipt.
 * @category models
 */
export class ReplayApi extends Domain.Api("ReplayApi", {
  model: Review,
  commands: [],
  queries: ["OpenItems"],
  streams: [],
  views: []
}) {}
