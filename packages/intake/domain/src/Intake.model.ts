import * as Layer from "effect/Layer"

import * as Domain from "@alchemy.run/domain"

import { Docket } from "./Docket/Docket.aggregate.ts"
import { MessageStatus, MessageStatusLive } from "./Docket/MessageStatus.query.ts"

/** Own message settlement independently of calendar and Review delivery.
 * @category models
 */
export class Intake extends Domain.Model("Intake", { aggregates: [Docket], queries: [MessageStatus] }) {}

/** Run the Intake model with an in-memory event history.
 * @category layers
 */
export const IntakeMemory = Intake.layer(MessageStatusLive).pipe(Layer.provide(Domain.InMemory))
