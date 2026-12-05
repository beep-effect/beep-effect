/**
 * Vault sync declarations for the event-sourced documents slice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Domain from "@alchemy.run/domain";
import * as S from "effect/Schema";
import * as E from "./SyncOperation.events.ts";
import { SyncRuleViolation } from "./SyncRuleViolation.rejection.ts";
import * as V from "./Values.ts";
/**
 * LeaseOperation vault sync contract.
 *
 * **Example** (Build a command for dispatch)
 * ```ts
 * import * as V from "@beep/documents-domain/aggregates/VaultSync";
 * const command=V.LeaseOperation.make({operationId:V.OperationId.make("documents_sync_operation_a1"),holder:"worker",leaseMillis:30000,parentRemoteId:null,itemRemoteId:null});
 * console.log(command._tag);
 * ```
 * @category aggregates
 * @since 0.0.0
 */
export class LeaseOperation extends Domain.Command("LeaseOperation", {
  input: {
    operationId: V.OperationId,
    holder: S.NonEmptyString,
    leaseMillis: S.Finite,
    parentRemoteId: S.NullOr(V.RemoteItemId),
    itemRemoteId: S.NullOr(V.RemoteItemId),
  },
  events: [E.OperationLeased],
  rejects: [SyncRuleViolation],
}) {}
