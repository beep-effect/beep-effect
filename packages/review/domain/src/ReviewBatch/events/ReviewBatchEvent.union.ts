import * as S from "effect/Schema"

import * as BatchLocked from "./BatchLocked.event.ts"
import * as VerdictRecorded from "./VerdictRecorded.event.ts"

/** Facts accepted by the Review batch history reader.
 * @category events
 */
export const ReviewBatchEvent = S.Union([VerdictRecorded.Event, BatchLocked.Event])
