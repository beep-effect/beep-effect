/**
 * Vault sync declarations for the event-sourced documents slice.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Domain from "@alchemy.run/domain";
import * as E from "./SyncOperation.events.ts";
import { SyncRuleViolation } from "./SyncRuleViolation.rejection.ts";
import * as V from "./Values.ts";
/**
 * SupersedeOperation vault sync contract.
 *
 * **Example** (Build a command for dispatch)
 * ```ts
 * import * as V from "@beep/documents-domain/aggregates/VaultSync";
 * const command=V.SupersedeOperation.make({operationId:V.OperationId.make("documents_sync_operation_a1"),reason:"kind-replaced"});
 * console.log(command._tag);
 * ```
 * @category aggregates
 * @since 0.0.0
 */
export class SupersedeOperation extends Domain.Command("SupersedeOperation", {
  input: { operationId: V.OperationId, reason: V.SupersedeReason },
  events: [E.OperationSuperseded],
  rejects: [SyncRuleViolation],
}) {}
