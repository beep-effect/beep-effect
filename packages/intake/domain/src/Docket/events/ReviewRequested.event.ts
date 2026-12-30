import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import type { State } from "../Docket.state.ts"
import { DeadlineReview } from "../values/DeadlineReview.value.ts"

/** Preserve the source message and provisional entry for the Intake host.
 * @category events
 */
export class Event extends Domain.Event("ReviewRequested", { messageId: S.NonEmptyString, review: DeadlineReview }) {}

/** The question is ready for submission even if delivery must be retried.
 * @category events
 */
export const evolve = (): typeof State.Type => ({ status: "review-requested" })
