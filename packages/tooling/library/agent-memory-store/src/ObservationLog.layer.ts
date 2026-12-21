/**
 * Durable observation journal, isolated from admission and retrieval.
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as EventJournal from "effect/eventlog/EventJournal";
import * as EventLog from "effect/eventlog/EventLog";
import * as EventLogEncryption from "effect/eventlog/EventLogEncryption";
import * as SqlEventJournal from "effect/eventlog/SqlEventJournal";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { ObservationError } from "./AgentMemoryStore.errors.ts";
import { ObservationEvents, ObservedEvent } from "./Observation.events.ts";
import { ObservationLog } from "./ObservationLog.service.ts";
import type { NodeId } from "./NodeIdentity.models.ts";
import type { ObservationEvent } from "./Observation.events.ts";

const handlers = EventLog.group(ObservationEvents, (group) => group.handle("Observed", () => Effect.void));
const identity = Layer.effect(EventLog.Identity, EventLog.makeIdentity).pipe(
  Layer.provide(EventLogEncryption.layerSubtle)
);
const journal = Layer.effect(
  EventJournal.EventJournal,
  SqlEventJournal.make({
    entryTable: "agent_memory_observations",
    remotesTable: "agent_memory_observation_remotes",
  }).pipe(Effect.mapError((cause) => ObservationError.fromUnknown("openJournal", cause)))
);
const runtime = handlers.pipe(
  Layer.provideMerge(EventLog.layerEventLog),
  Layer.provide(identity),
  Layer.provideMerge(journal)
);
const decode = S.decodeUnknownEffect(ObservedEvent.payloadSchemaBinary);
const decodeRows = S.decodeUnknownEffect(S.Array(S.Struct({ payload: S.Uint8Array })));
const validate = S.encodeEffect(ObservedEvent.payloadSchemaBinary);
const make = Effect.gen(function* () {
  const log = yield* EventLog.EventLog;
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const schema = EventLog.schema(ObservationEvents);
  return ObservationLog.of({
    observe: Effect.fn("ObservationLog.observe")(
      function* (event: ObservationEvent) {
        yield* validate(event);
        yield* log.write({ schema, event: "Observed", payload: event });
      },
      Effect.mapError((cause) => ObservationError.fromUnknown("observe", cause))
    ),
    distinctLineageCount: Effect.fn("ObservationLog.distinctLineageCount")(
      function* (nodeId: NodeId) {
        const entries =
          yield* sql`SELECT payload FROM agent_memory_observations WHERE event='Observed' AND primary_key=${nodeId}`.pipe(
            Effect.flatMap(decodeRows)
          );
        const observations = yield* Effect.forEach(entries, (entry) => decode(entry.payload), { concurrency: 1 });
        return HashSet.size(HashSet.fromIterable(A.map(observations, (event) => event.lineage)));
      },
      Effect.mapError((cause) => ObservationError.fromUnknown("distinctLineageCount", cause))
    ),
  });
});

/**
 * Stores typed observations in their own append-only SQL event journal.
 * **Details**
 * Rebuilding the layer preserves distinct-lineage counts; repeated events by
 * one lineage count once, across all four observation kinds. Counts have no
 * path into admission or retrieval.
 * **Example** (Provide a SQL client)
 * ```ts
 * import { ObservationLogLayer, makeMemorySqlClientLayer } from "@beep/agent-memory-store"
 * import * as Layer from "effect/Layer"
 * const observations = ObservationLogLayer.pipe(Layer.provide(makeMemorySqlClientLayer({ filename: ":memory:" })))
 * console.log(observations)
 * ```
 * @category layers
 * @since 0.0.0
 */
export const ObservationLogLayer: Layer.Layer<ObservationLog, ObservationError, SqlClient.SqlClient> = Layer.effect(
  ObservationLog,
  make
).pipe(Layer.provide(Layer.fresh(runtime)));
