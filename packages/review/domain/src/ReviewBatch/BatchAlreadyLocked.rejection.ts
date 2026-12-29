import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { BatchId } from "./values/Judgment.value.ts"

/** A closed batch reports the time of the first lock.
 * @category rejections
 */
export class BatchAlreadyLocked extends Domain.Rejection("BatchAlreadyLocked", {
  batchId: BatchId,
  lockedAt: S.DateTimeUtcFromMillis
}) {}
