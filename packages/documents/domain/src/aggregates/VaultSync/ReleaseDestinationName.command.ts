/**
 * Vault sync declarations for the event-sourced documents slice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Domain from "@alchemy.run/domain";
import * as E from "./DestinationNameReservation.events.ts";
import { SyncRuleViolation } from "./SyncRuleViolation.rejection.ts";
import * as V from "./Values.ts";
/**
 * ReleaseDestinationName vault sync contract.
 *
 * **Example** (Build a command for dispatch)
 * ```ts
 * import * as V from "@beep/documents-domain/aggregates/VaultSync";
 * const command=V.ReleaseDestinationName.make({reservationKey:V.reservationKey({orgId:1,name:"vault"}),destinationId:V.DestinationId.make("documents_sync_destination_avault")});
 * console.log(command._tag);
 * ```
 * @category aggregates
 * @since 0.0.0
 */
export class ReleaseDestinationName extends Domain.Command("ReleaseDestinationName", {
  input: { reservationKey: V.ReservationKey, destinationId: V.DestinationId },
  events: [E.DestinationNameReleased],
  rejects: [SyncRuleViolation],
}) {}
