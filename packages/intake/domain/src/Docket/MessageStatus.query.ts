import * as Effect from "effect/Effect"

import * as Domain from "@alchemy.run/domain"

import { IntakeStatus, IntakeStatusRequest } from "@beep/intake-contract"

import { Docket } from "./Docket.aggregate.ts"

/** Read the current assessment status for one authorized provider message.
 * @category queries
 */
export class MessageStatus extends Domain.Query("MessageStatus", {
  input: IntakeStatusRequest.fields,
  success: IntakeStatus
}) {}

/** Read directly from the message stream so the next poll sees a completed attempt.
 * @category layers
 */
export const MessageStatusLive = MessageStatus.toLayer(
  Effect.gen(function* () {
    const client = yield* Docket
    return ({ messageId }) => Effect.map(client.get(Docket.ref(messageId)), (state) => state.status)
  })
)
