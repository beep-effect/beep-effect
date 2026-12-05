/**
 * Vault sync declarations for the event-sourced documents slice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Domain from "@alchemy.run/domain";
import * as S from "effect/Schema";
import * as E from "./SyncOperation.events.ts";
import * as V from "./Values.ts";
/**
 * ExpireLease vault sync contract.
 *
 * **Example** (Build a command for dispatch)
 * ```ts
 * import * as V from "@beep/documents-domain/aggregates/VaultSync";
 * const command=V.ExpireLease.make({operationId:V.OperationId.make("documents_sync_operation_a1"),attempt:1});
 * console.log(command._tag);
 * ```
 * @category aggregates
 * @since 0.0.0
 */
export class ExpireLease extends Domain.Command("ExpireLease", {
  input: { operationId: V.OperationId, attempt: S.Int },
  events: [E.OperationLeaseExpired],
}) {}
