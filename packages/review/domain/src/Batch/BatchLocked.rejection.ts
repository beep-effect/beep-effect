import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { BatchId } from "./values/Judgment.value.ts"

/** A closed batch reports the time of the first lock.
 * @category rejections
 */
export class BatchLocked extends Domain.Rejection("BatchLocked", {
  batchId: BatchId,
  lockedAt: S.DateTimeUtcFromMillis
}) {}
