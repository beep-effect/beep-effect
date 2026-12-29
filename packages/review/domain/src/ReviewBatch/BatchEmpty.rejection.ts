import * as Domain from "@alchemy.run/domain"

import { BatchId } from "./values/Judgment.value.ts"

/** No judgment exists to carry the lock.
 * @category rejections
 */
export class BatchEmpty extends Domain.Rejection("BatchEmpty", { batchId: BatchId }) {}
