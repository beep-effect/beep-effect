/**
 * Storage schema of the Postgres `Platform` driver for `@alchemy.run/domain`.
 *
 * **Details**
 *
 * Six tables back the aggregate and policy half of the platform: the hosted
 * model claim, aggregate instances (the single-writer row lock), committed
 * events with provenance and schema-version columns, command receipts,
 * scheduled commands and the delivery outbox. Every table name carries the
 * configured `tablePrefix`. JSON columns are `jsonb` holding the kernel's JSON
 * as is; the driver never decodes event payloads. Times are epoch
 * milliseconds in `bigint` columns, the platform's own clock.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { EnvelopeJson } from "@alchemy.run/domain/Platform";
import { TraceJson } from "@alchemy.run/domain/Telemetry";
import { $AlchemyPostgresId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as SqlClient from "effect/sql/SqlClient";
import { AlchemyPostgresError } from "./AlchemyPostgres.errors.ts";
import type { AlchemyPostgresConfig } from "./AlchemyPostgres.config.ts";

const $I = $AlchemyPostgresId.create("AlchemyPostgres.schema");

/**
 * **Example** (Guard a schedule status)
 *
 * ```ts
 * import { ScheduleStatus } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * console.log(ScheduleStatus.is.pending("pending")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ScheduleStatus = LiteralKit(["pending", "executed", "rejected", "cancelled"]).pipe(
  $I.annoteSchema("ScheduleStatus", {
    description:
      "Lifecycle of a scheduled command: pending until it fires (executed, or rejected without a receipt) or is cancelled.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type ScheduleStatus = typeof ScheduleStatus.Type;

/**
 * **Example** (Guard a delivery status)
 *
 * ```ts
 * import { DeliveryStatus } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * console.log(DeliveryStatus.is.delivered("delivered")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const DeliveryStatus = LiteralKit(["pending", "delivered"]).pipe(
  $I.annoteSchema("DeliveryStatus", {
    description: "Lifecycle of an outbox delivery: pending until its target ran it.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type DeliveryStatus = typeof DeliveryStatus.Type;

/**
 * The table names of one driver configuration, each carrying its prefix.
 *
 * **Example** (Names under the default prefix)
 *
 * ```ts
 * import { AlchemyPostgresConfig } from "@beep/alchemy-postgres/AlchemyPostgres.config"
 * import { AlchemyPostgresTables } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const tables = AlchemyPostgresTables.of(AlchemyPostgresConfig.make({}))
 * console.log(tables.aggregateEvent) // "alchemy_aggregate_event"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AlchemyPostgresTables extends S.Opaque<AlchemyPostgresTables, { readonly brand: unique symbol }>()(
  S.Struct({
    hostedModel: S.NonEmptyString,
    aggregateInstance: S.NonEmptyString,
    aggregateEvent: S.NonEmptyString,
    aggregateReceipt: S.NonEmptyString,
    aggregateSchedule: S.NonEmptyString,
    delivery: S.NonEmptyString,
    consumerGeneration: S.NonEmptyString,
    consumerInput: S.NonEmptyString,
    viewKey: S.NonEmptyString,
    viewEntry: S.NonEmptyString,
    projectionPartition: S.NonEmptyString,
    streamKey: S.NonEmptyString,
    streamEntry: S.NonEmptyString,
    backfillKv: S.NonEmptyString,
    backfillJob: S.NonEmptyString,
    projectionCursor: S.NonEmptyString,
    hostKey: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("AlchemyPostgresTables", {
      description: "Prefixed names of the driver's tables for one configuration.",
    })
  )
) {
  /**
   * The table names under a configuration's `tablePrefix`.
   *
   * @since 0.0.0
   */
  static readonly of = (config: AlchemyPostgresConfig): AlchemyPostgresTables =>
    AlchemyPostgresTables.make({
      hostedModel: `${config.tablePrefix}hosted_model`,
      aggregateInstance: `${config.tablePrefix}aggregate_instance`,
      aggregateEvent: `${config.tablePrefix}aggregate_event`,
      aggregateReceipt: `${config.tablePrefix}aggregate_receipt`,
      aggregateSchedule: `${config.tablePrefix}aggregate_schedule`,
      delivery: `${config.tablePrefix}delivery`,
      consumerGeneration: `${config.tablePrefix}consumer_generation`,
      consumerInput: `${config.tablePrefix}consumer_input`,
      viewKey: `${config.tablePrefix}view_key`,
      viewEntry: `${config.tablePrefix}view_entry`,
      projectionPartition: `${config.tablePrefix}projection_partition`,
      streamKey: `${config.tablePrefix}stream_key`,
      streamEntry: `${config.tablePrefix}stream_entry`,
      backfillKv: `${config.tablePrefix}backfill_kv`,
      backfillJob: `${config.tablePrefix}backfill_job`,
      projectionCursor: `${config.tablePrefix}projection_cursor`,
      hostKey: `${config.tablePrefix}host_key`,
    });
}

const sqlPgSafeIntFromBigInt = S.BigInt.pipe(
  S.decodeTo(
    S.Int,
    SchemaTransformation.transform({
      decode: (value: bigint) => Number(value),
      encode: (value: number) => BigInt(value),
    })
  )
);
const pgliteInt8 = S.Int;
const postgresJsInt8 = S.NumberFromString.check(S.isInt());
const Int8 = S.Union([pgliteInt8, postgresJsInt8, sqlPgSafeIntFromBigInt]);

/**
 * **Example** (Decode an instance row)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { InstanceRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(InstanceRow)({ state: null, version: 0, routed: null })
 * Effect.runPromise(program).then((row) => console.log(row.version)) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class InstanceRow extends S.Opaque<InstanceRow, { readonly brand: unique symbol }>()(
  S.Struct({
    state: S.Unknown,
    version: S.Int,
    routed: S.NullOr(S.Record(S.String, S.Finite)),
  }).pipe(
    $I.annoteSchema("InstanceRow", {
      description: "Stored state, version and catch-up cursors of one aggregate instance.",
    })
  )
) {}

/**
 * Row of the aggregate event table as the platform reads it back: the event
 * tag, the schema version it was written at, its JSON and kernel envelope.
 *
 * **Example** (Decode an event row)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { EventRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(EventRow)({
 *   tag: "Opened",
 *   schema_version: 1,
 *   event: { _tag: "Opened" },
 *   envelope: { id: "a-1", stream: "Account/a-1", seq: 1, at: 0, commandId: "c-1" },
 * })
 * Effect.runPromise(program).then((row) => console.log(row.envelope.seq)) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EventRow extends S.Opaque<EventRow, { readonly brand: unique symbol }>()(
  S.Struct({
    tag: S.String,
    schema_version: S.Int,
    event: S.Unknown,
    envelope: EnvelopeJson,
  }).pipe(
    $I.annoteSchema("EventRow", {
      description: "A committed event as read back from the event table: its JSON and kernel envelope.",
    })
  )
) {}

/**
 * **Example** (Decode a receipt)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { AcceptedResult } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(AcceptedResult)({
 *   _tag: "Accepted",
 *   receipt: { stream: "Account/a-1", version: 1, events: [], reply: null },
 * })
 * Effect.runPromise(program).then((result) => console.log(result.receipt.version)) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AcceptedResult = S.TaggedStruct("Accepted", {
  receipt: S.Struct({
    stream: S.String,
    version: S.Int,
    events: S.Array(S.Unknown),
    reply: S.Unknown,
  }),
  fingerprint: S.String.pipe(
    S.annotateKey({
      description:
        "SHA-256 of the encoded command, kept when the sender named the command id; a resend under that id with another fingerprint is refused as reused.",
    }),
    S.optionalKey
  ),
}).pipe(
  $I.annoteSchema("AcceptedResult", {
    description: "The stored receipt of an accepted command, replayed to a duplicate send.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AcceptedResult = typeof AcceptedResult.Type;

/**
 * **Example** (Decode stored metadata)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { StoredSendMeta } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(StoredSendMeta)({ commandId: "remind", context: {}, link: true })
 * Effect.runPromise(program).then((meta) => console.log(meta.commandId)) // "remind"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StoredSendMeta extends S.Opaque<StoredSendMeta, { readonly brand: unique symbol }>()(
  S.Struct({
    commandId: S.String,
    context: S.Record(S.String, S.Unknown),
    correlationId: S.optionalKey(S.String),
    trace: S.optionalKey(TraceJson),
    link: S.optionalKey(S.Boolean),
    fingerprint: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("StoredSendMeta", {
      description: "Send metadata (command id, encoded request context, flow and trace) kept with a scheduled command.",
    })
  )
) {}

/**
 * Row of the schedule table that a scheduled-command pass fires.
 *
 * **Example** (Decode a schedule row)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { ScheduleRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(ScheduleRow)({
 *   id: "a-1",
 *   command_id: "remind",
 *   command: { _tag: "Remind" },
 *   meta: { commandId: "remind", context: {} },
 *   status: "pending",
 *   due_at: 1000,
 * })
 * Effect.runPromise(program).then((row) => console.log(row.status)) // "pending"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ScheduleRow extends S.Opaque<ScheduleRow, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    command_id: S.String,
    command: S.Unknown,
    meta: StoredSendMeta,
    due_at: Int8,
    status: ScheduleStatus,
  }).pipe(
    $I.annoteSchema("ScheduleRow", {
      description: "A scheduled command with its stored metadata and lifecycle status.",
    })
  )
) {}

const Root = S.Struct({ source: S.String, seq: S.Finite }).pipe(
  $I.annoteSchema("Root", {
    description: "The aggregate event a delivery or entry derives from, through any views: its stream and seq.",
  })
);

const Revision = S.Struct({
  root: S.String,
  n: S.Finite,
  before: S.optionalKey(
    S.Struct({
      tag: S.String,
      event: S.Unknown,
      state: S.optionalKey(S.Unknown),
      routes: S.Array(S.String).pipe(S.optionalKey),
    })
  ),
  gone: S.optionalKey(S.Literal(true)),
  done: S.optionalKey(S.Literal(true)),
  recall: S.optionalKey(S.Struct({ name: S.String, input: S.Unknown, through: S.Finite })),
}).pipe(
  $I.annoteSchema("Revision", {
    description: "What a rewrite of a source tells a view or projection key about one event it was given.",
  })
);

/**
 * The kernel's `Delivery`, as stored in the outbox.
 *
 * **Example** (Decode a stored delivery)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { DeliveryJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(DeliveryJson)({
 *   target: { kind: "policy", name: "Provisioning" },
 *   key: "Account/a-1",
 *   source: "Account/a-1",
 *   seq: 1,
 *   origin: "Account",
 *   tag: "Opened",
 *   event: { _tag: "Opened" },
 *   envelope: { id: "a-1", stream: "Account/a-1", seq: 1, at: 0, commandId: "c-1" },
 * })
 * Effect.runPromise(program).then((delivery) => console.log(delivery.target.kind)) // "policy"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DeliveryJson extends S.Opaque<DeliveryJson, { readonly brand: unique symbol }>()(
  S.Struct({
    target: S.Struct({
      kind: S.Literals(["view", "policy", "projection"]),
      name: S.String,
      generation: S.Finite.pipe(S.optionalKey),
      inPlace: S.optionalKey(S.Boolean),
    }),
    key: S.String,
    routes: S.Array(S.String).pipe(S.optionalKey),
    source: S.String,
    seq: S.Finite,
    origin: S.String,
    tag: S.String,
    event: S.Unknown,
    envelope: EnvelopeJson,
    state: S.optionalKey(S.Unknown),
    history: S.optionalKey(S.Boolean),
    root: S.optionalKey(Root),
    revision: S.optionalKey(Revision),
  }).pipe(
    $I.annoteSchema("DeliveryJson", {
      description: "A unit of work routed from an aggregate to a consumer, as kept in the outbox.",
    })
  )
) {}

/**
 * Row of the outbox the delivery worker drains in position order.
 *
 * **Example** (Decode an outbox row)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { DeliveryRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(DeliveryRow)({
 *   position: "7",
 *   producer: "Account",
 *   delivery: {
 *     target: { kind: "policy", name: "Provisioning" },
 *     key: "Account/a-1",
 *     source: "Account/a-1",
 *     seq: 1,
 *     origin: "Account",
 *     tag: "Opened",
 *     event: { _tag: "Opened" },
 *     envelope: { id: "a-1", stream: "Account/a-1", seq: 1, at: 0, commandId: "c-1" },
 *   },
 * })
 * Effect.runPromise(program).then((row) => console.log(row.position)) // 7
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DeliveryRow extends S.Opaque<DeliveryRow, { readonly brand: unique symbol }>()(
  S.Struct({
    position: Int8,
    producer: S.String,
    delivery: DeliveryJson,
  }).pipe(
    $I.annoteSchema("DeliveryRow", {
      description: "An outbox row: its position, the aggregate or view that produced it and the delivery.",
    })
  )
) {}

const Checkpoints = S.Record(S.String, S.Finite);

const EmittedRange = S.Struct({
  commandId: S.String,
  sourceSeq: S.Finite,
  after: S.Finite,
  through: S.Finite,
}).pipe(
  $I.annoteSchema("EmittedRange", {
    description: "The entries a view key emitted for one command's deliveries from one source.",
  })
);

/**
 * The stored snapshot of one view key, as the kernel's `StoredViewSnapshot`.
 *
 * **Example** (Decode an empty snapshot)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { ViewSnapshotJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(ViewSnapshotJson)({ state: null, version: 0, checkpoints: {}, seq: 0 })
 * Effect.runPromise(program).then((snapshot) => console.log(snapshot.seq)) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ViewSnapshotJson extends S.Opaque<ViewSnapshotJson, { readonly brand: unique symbol }>()(
  S.Struct({
    state: S.Unknown,
    version: S.Int,
    checkpoints: Checkpoints,
    seq: S.Int,
    generation: S.Int.pipe(S.optionalKey),
    last: S.optionalKey(S.Struct({ stream: S.String, seq: S.Finite })),
    emitted: S.optionalKey(S.Record(S.String, EmittedRange)),
    folded: S.optionalKey(Checkpoints),
  }).pipe(
    $I.annoteSchema("ViewSnapshotJson", {
      description:
        "A view key's encoded state, applied-delivery count, per-source checkpoints, emitted-event count, and the last fact and per-source command emissions it reflects.",
    })
  )
) {}

/**
 * **Example** (Decode a view entry)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { ViewEntryJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(ViewEntryJson)({
 *   seq: 1,
 *   event: { _tag: "Line" },
 *   envelope: { id: "a-1", stream: "Statement/a-1", seq: 1, at: 0, commandId: "c-1" },
 *   state: { lines: 1 },
 * })
 * Effect.runPromise(program).then((entry) => console.log(entry.seq)) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ViewEntryJson extends S.Opaque<ViewEntryJson, { readonly brand: unique symbol }>()(
  S.Struct({
    seq: S.Int,
    event: S.Unknown,
    envelope: EnvelopeJson,
    state: S.Unknown,
    root: S.optionalKey(Root),
  }).pipe(
    $I.annoteSchema("ViewEntryJson", {
      description: "An event a view key emitted, its envelope, and the key's encoded state after it.",
    })
  )
) {}

/**
 * Row of the view entry table: an entry's columns, with the aggregate event it
 * derives from as `root` (NULL on entries written before roots were kept).
 *
 * **Example** (Read a row back as an entry)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { ViewEntryRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(ViewEntryRow)({
 *   seq: 1,
 *   event: { _tag: "Line" },
 *   envelope: { id: "a-1", stream: "Statement/a-1", seq: 1, at: 0, commandId: "c-1" },
 *   state: { lines: 1 },
 *   root: { source: "Account/a-1", seq: 3 },
 * })
 * Effect.runPromise(program).then((row) => console.log(ViewEntryRow.toEntry(row).root)) // { source: "Account/a-1", seq: 3 }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ViewEntryRow extends S.Opaque<ViewEntryRow, { readonly brand: unique symbol }>()(
  S.Struct({
    seq: S.Int,
    event: S.Unknown,
    envelope: EnvelopeJson,
    state: S.Unknown,
    root: S.NullOr(Root),
  }).pipe(
    $I.annoteSchema("ViewEntryRow", {
      description: "A view entry as stored: its columns, with a NULL root on entries written before roots were kept.",
    })
  )
) {
  /**
   * The kernel's entry for a row: `root` only when the row has one.
   *
   * @since 0.0.0
   */
  static readonly toEntry = ({ root, ...entry }: ViewEntryRow): ViewEntryJson =>
    ViewEntryJson.make(
      O.match(O.fromNullOr(root), { onNone: () => entry, onSome: (kept) => ({ ...entry, root: kept }) })
    );
}

/**
 * The stored progress of one stream key, as the kernel's `StreamMeta`.
 *
 * **Example** (Decode an empty stream meta)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { StreamMetaJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(StreamMetaJson)({ seq: 0, checkpoints: {}, origin: [0, 0] })
 * Effect.runPromise(program).then((meta) => console.log(meta.origin)) // [0, 0]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StreamMetaJson extends S.Opaque<StreamMetaJson, { readonly brand: unique symbol }>()(
  S.Struct({
    seq: S.Int,
    checkpoints: Checkpoints,
    origin: S.Tuple([S.Finite, S.Finite]),
    generation: S.optionalKey(S.Finite),
    roots: S.optionalKey(Checkpoints),
    inherited: S.optionalKey(Checkpoints),
  }).pipe(
    $I.annoteSchema("StreamMetaJson", {
      description:
        "A stream key's entry count, its writer's per-source checkpoints, the last applied write's origin and generation, and the aggregate roots handled per generation.",
    })
  )
) {}

/**
 * **Example** (Decode a stream entry)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { StreamEntryJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(StreamEntryJson)({
 *   seq: 1,
 *   event: { _tag: "CardChanged" },
 *   envelope: { id: "a-1", stream: "AccountCard/a-1", seq: 1, at: 0, commandId: "c-1" },
 * })
 * Effect.runPromise(program).then((entry) => console.log(entry.envelope.stream)) // "AccountCard/a-1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StreamEntryJson extends S.Opaque<StreamEntryJson, { readonly brand: unique symbol }>()(
  S.Struct({
    seq: S.Int,
    event: S.Unknown,
    envelope: EnvelopeJson,
    from: S.optionalKey(S.Struct({ source: S.String, seq: S.Finite })),
  }).pipe(
    $I.annoteSchema("StreamEntryJson", {
      description: "An event appended to a stream key, with the envelope the platform stamped on it.",
    })
  )
) {}

/**
 * Row of the stream entry table: an entry's columns, with the source event its
 * writer appended it for as `appended_for` (NULL on entries written before it
 * was kept).
 *
 * **Example** (Read a row back as an entry)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { StreamEntryRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(StreamEntryRow)({
 *   seq: 1,
 *   event: { _tag: "CardChanged" },
 *   envelope: { id: "a-1", stream: "AccountCard/a-1", seq: 1, at: 0, commandId: "c-1" },
 *   appended_for: null,
 * })
 * Effect.runPromise(program).then((row) => console.log("from" in StreamEntryRow.toEntry(row))) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class StreamEntryRow extends S.Opaque<StreamEntryRow, { readonly brand: unique symbol }>()(
  S.Struct({
    seq: S.Int,
    event: S.Unknown,
    envelope: EnvelopeJson,
    appended_for: S.NullOr(Root),
  }).pipe(
    $I.annoteSchema("StreamEntryRow", {
      description:
        "A stream entry as stored: its columns, with a NULL source event on entries written before it was kept.",
    })
  )
) {
  /**
   * The kernel's entry for a row: `from` only when the row has one.
   *
   * @since 0.0.0
   */
  static readonly toEntry = ({ appended_for, ...entry }: StreamEntryRow): StreamEntryJson =>
    StreamEntryJson.make(
      O.match(O.fromNullOr(appended_for), { onNone: () => entry, onSome: (from) => ({ ...entry, from }) })
    );
}

/**
 * One delivery a projection key accepted, in the key's immutable input log.
 *
 * **Example** (Decode an accepted delivery)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { AcceptedJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(AcceptedJson)({
 *   position: 1,
 *   at: 0,
 *   delivery: {
 *     target: { kind: "projection", name: "Ledger" },
 *     key: "a-1",
 *     source: "Account/a-1",
 *     seq: 1,
 *     origin: "Account",
 *     tag: "Opened",
 *     event: { _tag: "Opened" },
 *     envelope: { id: "a-1", stream: "Account/a-1", seq: 1, at: 0, commandId: "c-1" },
 *   },
 * })
 * Effect.runPromise(program).then((accepted) => console.log(accepted.position)) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AcceptedJson extends S.Opaque<AcceptedJson, { readonly brand: unique symbol }>()(
  S.Struct({
    position: S.Int,
    delivery: DeliveryJson,
    at: Int8,
  }).pipe(
    $I.annoteSchema("AcceptedJson", {
      description:
        "A delivery in a consumer key's input log: its position from 1, the delivery and when it was accepted.",
    })
  )
) {}

/**
 * Row of the projection partition table: how far one key's input log has been
 * processed.
 *
 * **Example** (Decode a fresh partition)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { PartitionRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(PartitionRow)({ processed: 0 })
 * Effect.runPromise(program).then((row) => console.log(row.processed)) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PartitionRow extends S.Opaque<PartitionRow, { readonly brand: unique symbol }>()(
  S.Struct({
    processed: S.Int,
  }).pipe(
    $I.annoteSchema("PartitionRow", {
      description: "How many deliveries of a projection key's input log have been processed.",
    })
  )
) {}

/**
 * Row of the projection cursor table, keyed by projection key and source. The
 * schema migration moves the cursors that beta.87 kept on the partition row here.
 *
 * **Example** (Decode a cursor row)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 * import { CursorRow } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = S.decodeUnknownEffect(CursorRow)({ source: "Account/a-1", intake: 2, processed: 1 })
 * Effect.runPromise(program).then((row) => console.log(row.processed)) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CursorRow extends S.Opaque<CursorRow, { readonly brand: unique symbol }>()(
  S.Struct({
    source: S.String,
    intake: S.Int,
    processed: S.Int,
  }).pipe(
    $I.annoteSchema("CursorRow", {
      description: "A projection key's accepted and processed `seq` for one source stream.",
    })
  )
) {}

/**
 * Encode any kernel JSON value as the text a `jsonb` parameter binds.
 *
 * **Example** (Encode a value)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { encodeJson } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * Effect.runPromise(encodeJson({ seq: 1 })).then(console.log) // {"seq":1}
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const encodeJson: (value: unknown) => Effect.Effect<string, S.SchemaError> = S.encodeUnknownEffect(
  S.fromJsonString(S.Unknown)
);

const ddl = (sql: SqlClient.SqlClient, tables: AlchemyPostgresTables, prefix: string) => [
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.hostedModel)} (
    model text PRIMARY KEY,
    legacy_data boolean NOT NULL,
    sagas jsonb NOT NULL,
    built_at bigint NOT NULL
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.aggregateInstance)} (
    model text NOT NULL,
    aggregate text NOT NULL,
    id text NOT NULL,
    state jsonb,
    version integer NOT NULL,
    routed jsonb,
    PRIMARY KEY (model, aggregate, id)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.aggregateEvent)} (
    model text NOT NULL,
    aggregate text NOT NULL,
    id text NOT NULL,
    seq integer NOT NULL,
    tag text NOT NULL,
    event jsonb NOT NULL,
    envelope jsonb NOT NULL,
    schema_version integer NOT NULL DEFAULT 1,
    command_id text NOT NULL,
    correlation_id text,
    principal text,
    source_kind text,
    context jsonb NOT NULL,
    at bigint NOT NULL,
    PRIMARY KEY (model, aggregate, id, seq)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.aggregateReceipt)} (
    model text NOT NULL,
    aggregate text NOT NULL,
    id text NOT NULL,
    command_id text NOT NULL,
    result jsonb NOT NULL,
    at bigint NOT NULL,
    PRIMARY KEY (model, aggregate, id, command_id)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.aggregateSchedule)} (
    model text NOT NULL,
    aggregate text NOT NULL,
    id text NOT NULL,
    command_id text NOT NULL,
    command jsonb NOT NULL,
    meta jsonb NOT NULL,
    due_at bigint NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'executed', 'rejected', 'cancelled')),
    updated_at bigint NOT NULL,
    PRIMARY KEY (model, aggregate, id, command_id)
  )`,
  sql`CREATE INDEX IF NOT EXISTS ${sql(`${prefix}aggregate_schedule_due_idx`)}
    ON ${sql(tables.aggregateSchedule)} (model, aggregate, status, due_at)`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.delivery)} (
    position bigserial PRIMARY KEY,
    model text NOT NULL,
    producer text NOT NULL,
    source text NOT NULL,
    source_seq integer NOT NULL,
    target_kind text NOT NULL,
    target_name text NOT NULL,
    target_key text NOT NULL,
    delivery jsonb NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'delivered')),
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at bigint NOT NULL DEFAULT 0,
    locked_until bigint NOT NULL DEFAULT 0,
    claimed_by text,
    at bigint NOT NULL
  )`,
  sql`DO $$ BEGIN
    ALTER TABLE ${sql(tables.delivery)} RENAME COLUMN aggregate TO producer;
  EXCEPTION WHEN undefined_column OR duplicate_column THEN NULL;
  END $$`,
  sql`CREATE INDEX IF NOT EXISTS ${sql(`${prefix}delivery_pending_idx`)}
    ON ${sql(tables.delivery)} (model, status, position)`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.consumerGeneration)} (
    model text NOT NULL,
    consumer text NOT NULL,
    generation integer NOT NULL,
    PRIMARY KEY (model, consumer)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.consumerInput)} (
    model text NOT NULL,
    consumer text NOT NULL,
    key text NOT NULL,
    position integer NOT NULL,
    source text NOT NULL,
    source_seq integer NOT NULL,
    delivery jsonb NOT NULL,
    at bigint NOT NULL,
    PRIMARY KEY (model, consumer, key, position)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.viewKey)} (
    model text NOT NULL,
    view text NOT NULL,
    key text NOT NULL,
    snapshot jsonb NOT NULL,
    routed jsonb,
    PRIMARY KEY (model, view, key)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.viewEntry)} (
    model text NOT NULL,
    view text NOT NULL,
    key text NOT NULL,
    seq integer NOT NULL,
    event jsonb NOT NULL,
    envelope jsonb NOT NULL,
    state jsonb,
    root jsonb,
    PRIMARY KEY (model, view, key, seq)
  )`,
  sql`ALTER TABLE ${sql(tables.viewEntry)} ADD COLUMN IF NOT EXISTS root jsonb`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.projectionPartition)} (
    model text NOT NULL,
    projection text NOT NULL,
    key text NOT NULL,
    processed integer NOT NULL,
    PRIMARY KEY (model, projection, key)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.projectionCursor)} (
    model text NOT NULL,
    projection text NOT NULL,
    key text NOT NULL,
    source text NOT NULL,
    intake integer NOT NULL,
    processed integer NOT NULL DEFAULT 0,
    PRIMARY KEY (model, projection, key, source)
  )`,
  sql`DO $$ BEGIN
    INSERT INTO ${sql(tables.projectionCursor)} (model, projection, key, source, intake, processed)
      SELECT partition.model, partition.projection, partition.key, accepted.key, accepted.value::integer,
        COALESCE((partition.checkpoints ->> accepted.key)::integer, 0)
      FROM ${sql(tables.projectionPartition)} partition, jsonb_each_text(partition.intake) accepted
      ON CONFLICT DO NOTHING;
    ALTER TABLE ${sql(tables.projectionPartition)} DROP COLUMN intake, DROP COLUMN checkpoints;
  EXCEPTION WHEN undefined_column THEN NULL;
  END $$`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.streamKey)} (
    model text NOT NULL,
    stream text NOT NULL,
    key text NOT NULL,
    meta jsonb NOT NULL,
    PRIMARY KEY (model, stream, key)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.streamEntry)} (
    model text NOT NULL,
    stream text NOT NULL,
    key text NOT NULL,
    seq integer NOT NULL,
    event jsonb NOT NULL,
    envelope jsonb NOT NULL,
    appended_for jsonb,
    PRIMARY KEY (model, stream, key, seq)
  )`,
  sql`ALTER TABLE ${sql(tables.streamEntry)} ADD COLUMN IF NOT EXISTS appended_for jsonb`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.backfillKv)} (
    model text NOT NULL,
    address text NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    PRIMARY KEY (model, address, key)
  )`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.backfillJob)} (
    model text NOT NULL,
    address text NOT NULL,
    job_id text NOT NULL,
    due_at bigint NOT NULL,
    revision integer NOT NULL DEFAULT 0,
    locked_until bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (model, address, job_id)
  )`,
  sql`CREATE INDEX IF NOT EXISTS ${sql(`${prefix}backfill_job_due_idx`)}
    ON ${sql(tables.backfillJob)} (model, due_at)`,
  sql`CREATE TABLE IF NOT EXISTS ${sql(tables.hostKey)} (
    subject text PRIMARY KEY,
    key text NOT NULL
  )`,
];

/**
 * Create the driver's tables when they are missing. Idempotent: every
 * statement is `IF NOT EXISTS`, and concurrent migrations serialize on a
 * transaction-scoped advisory lock keyed by the table prefix.
 *
 * **Example** (Migrate on the default prefix)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { AlchemyPostgresConfig } from "@beep/alchemy-postgres/AlchemyPostgres.config"
 * import { migrate } from "@beep/alchemy-postgres/AlchemyPostgres.schema"
 *
 * const program = migrate(AlchemyPostgresConfig.make({}))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category resource-management
 * @since 0.0.0
 */
export const migrate = Effect.fn("AlchemyPostgres.migrate")(
  function* (config: AlchemyPostgresConfig) {
    const sql = yield* SqlClient.SqlClient;
    const tables = AlchemyPostgresTables.of(config);
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`SELECT pg_advisory_xact_lock(hashtext(${`${config.tablePrefix}migrate`}))`;
        yield* Effect.forEach(ddl(sql, tables, config.tablePrefix), Effect.asVoid, { concurrency: 1, discard: true });
      })
    );
  },
  Effect.mapError((cause) => AlchemyPostgresError.fromUnknown("migrate", cause))
);
