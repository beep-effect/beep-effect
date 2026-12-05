/**
 * Vault sync declarations for the event-sourced documents slice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Domain from "@alchemy.run/domain";
import { Session } from "./Session.middleware.ts";
import * as E from "./SyncConflict.events.ts";
import { SyncRuleViolation } from "./SyncRuleViolation.rejection.ts";
import * as V from "./Values.ts";
/**
 * RecordConflict vault sync contract.
 *
 * **Example** (Build a command for dispatch)
 * ```ts
 * import * as V from "@beep/documents-domain/aggregates/VaultSync";
 * const command=V.RecordConflict.make({destinationId:V.DestinationId.make("documents_sync_destination_avault"),record:{publicId:V.ConflictId.make("documents_sync_conflict_a1"),destinationId:V.DestinationId.make("documents_sync_destination_avault"),workspaceId:1,remoteEventId:"event1",itemId:V.ItemId.make("documents_sync_item_a1"),evidence:"remote rename",reviewed:false}});
 * console.log(command._tag);
 * ```
 * @category aggregates
 * @since 0.0.0
 */
export class RecordConflict extends Domain.Command("RecordConflict", {
  middleware: [Session],
  input: { destinationId: V.DestinationId, record: E.ConflictRecord },
  events: [E.ConflictEventReserved],
  rejects: [SyncRuleViolation],
}) {}
