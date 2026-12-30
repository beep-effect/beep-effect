import * as Domain from "@alchemy.run/domain"

import { Review } from "./Review.model.ts"

/** Read open items and latest verdicts from a rebuilt snapshot.
 * @category models
 */
export class SnapshotApi extends Domain.Api("SnapshotApi", {
  model: Review,
  commands: [],
  queries: ["OpenItems", "LatestByItem"],
  streams: [],
  views: []
}) {}
