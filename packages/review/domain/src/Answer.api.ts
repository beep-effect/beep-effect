import * as Domain from "@alchemy.run/domain"

import { Review } from "./Review.model.ts"

/** Read questions due after replaying the answer log.
 * @category models
 */
export class AnswerApi extends Domain.Api("AnswerApi", {
  model: Review,
  commands: [],
  queries: ["QuestionsDue"],
  streams: [],
  views: []
}) {}
