import * as Domain from "@alchemy.run/domain"

import { Judgment } from "./values/Judgment.value.ts"

/** The next item revision would exceed the legacy log's safe integer range.
 * @category rejections
 */
export class RevisionExhausted extends Domain.Rejection("RevisionExhausted", {
  batchId: Judgment.fields.batchId,
  itemId: Judgment.fields.itemId
}) {}
