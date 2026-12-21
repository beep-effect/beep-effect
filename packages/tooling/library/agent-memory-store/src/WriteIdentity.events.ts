/**
 * Companion identity records preserve the frozen node-event wire format.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $AgentMemoryStoreId } from "@beep/identity/packages";
import * as Event from "effect/eventlog/Event";
import * as S from "effect/Schema";
import { NearDuplicateFlag } from "./Dedupe.models.ts";
import { NodeId, RevisionId } from "./NodeIdentity.models.ts";
import { LineageId } from "./Observation.events.ts";
import { WriteIdentity } from "./WriteIdentity.models.ts";

const $I = $AgentMemoryStoreId.create("WriteIdentity.events");

/**
 * **Example** (Inspect the companion record)
 * ```ts
 * import { WriteIdentified } from "@beep/agent-memory-store"
 * console.log(WriteIdentified.fields.identity)
 * ```
 * @category events
 * @since 0.0.0
 */
export class WriteIdentified extends S.Opaque<WriteIdentified, { readonly brand: unique symbol }>()(
  S.Struct({
    nodeId: NodeId,
    revisionId: RevisionId,
    author: LineageId,
    identity: WriteIdentity,
    flags: S.Array(NearDuplicateFlag),
  }).pipe(
    $I.annoteSchema("WriteIdentified", {
      description: "Write-time identity and advisory flags appended atomically with a physical node revision.",
    })
  )
) {}

/**
 * Records identity without changing the stable payload of a node event.
 * **Example** (Read the companion event tag)
 * ```ts
 * import { WriteIdentifiedEvent } from "@beep/agent-memory-store"
 * console.log(WriteIdentifiedEvent.tag)
 * ```
 * @category events
 * @since 0.0.0
 */
export const WriteIdentifiedEvent = Event.make({
  tag: "WriteIdentified",
  primaryKey: (payload: WriteIdentified) => payload.nodeId,
  payload: WriteIdentified,
});
