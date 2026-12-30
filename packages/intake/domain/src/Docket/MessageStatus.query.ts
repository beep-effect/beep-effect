import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

import { Docket } from "./Docket.aggregate.ts"
import { State } from "./Docket.state.ts"

/** Read the current assessment status for one authorized provider message.
 * @category queries
 */
export class MessageStatus extends Domain.Query("MessageStatus", {
  input: { messageId: S.NonEmptyString },
  success: State.fields.status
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
