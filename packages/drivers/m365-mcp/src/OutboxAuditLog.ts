/**
 * Local audit log of the Microsoft 365 outbox server.
 *
 * **Details**
 *
 * The log is append-only JSON Lines, one file per month, in a directory on
 * the workstation. A send writes a `send-intent` record that is flushed to
 * disk before the Graph call, then a `send-outcome` record with the same
 * audit id. Records hold recipients, subjects, attachment names, sizes and
 * digests; they never hold a message body or attachment bytes. The log is
 * never committed and never leaves the workstation.
 *
 * @category services
 * @since 0.1.0
 */

import { $M365McpId } from "@beep/identity/packages";
import { Line } from "@beep/jsonl/Line";
import { M365DraftResponseKind } from "@beep/m365";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import { constFalse, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Str from "effect/String";
import { emptyByDefault } from "./internal/OutboxFields.ts";
import { OutboxAttachmentDigest } from "./OutboxAttachmentSource.ts";
import { basisField, OutboxBasisChangedField } from "./OutboxBasis.ts";
import { OutboxSendMismatchField } from "./OutboxSendGuard.ts";

const $I = $M365McpId.create("OutboxAuditLog");

const AUDIT_DIRECTORY_MODE = 0o700;
const AUDIT_FILE_MODE = 0o600;
const AUDIT_FILE_SUFFIX = ".jsonl";
const AUDIT_ID_BYTES = 16;
const MONTH_PREFIX_LENGTH = 7;

const textEncoder = new TextEncoder();

/**
 * **Details**
 *
 * `sent`: Graph accepted the send. `refused`: nothing was sent, because the
 * guard found a mismatch or Graph rejected the request. `unknown`: the send
 * request may or may not have reached Graph.
 *
 * **Example** (Guard a send outcome)
 *
 * ```ts
 * import { OutboxSendOutcome } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * console.log(OutboxSendOutcome.is.unknown("unknown"))
 * // true
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export const OutboxSendOutcome = LiteralKit(["sent", "refused", "unknown"]).pipe(
  $I.annoteSchema("OutboxSendOutcome", { description: "How a send through the outbox ended." })
);

/**
 * **Example** (Type a send outcome)
 *
 * ```ts
 * import type { OutboxSendOutcome } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const outcome: OutboxSendOutcome = "sent"
 * console.log(outcome)
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export type OutboxSendOutcome = typeof OutboxSendOutcome.Type;

const stamp = {
  at: S.DateTimeUtcFromString.annotateKey({ description: "When the record was written (UTC, ISO-8601)." }),
  auditId: S.NonEmptyString.annotateKey({ description: "Audit id; a send's intent and outcome share one." }),
  version: S.tag(1).annotateKey({ description: "Record schema version." }),
};

const addresses = (description: string) => S.Array(S.String).annotateKey({ description });

/**
 * **Example** (Name the message a reply draft answers)
 *
 * ```ts
 * import { OutboxDraftResponseSource } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const source = OutboxDraftResponseSource.make({ kind: "reply", messageId: "source-id" })
 * console.log(source.kind)
 * // "reply"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftResponseSource extends S.Opaque<OutboxDraftResponseSource, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: M365DraftResponseKind.annotateKey({ description: "Whether the draft replies, replies to all or forwards." }),
    messageId: S.NonEmptyString.annotateKey({ description: "Graph id of the message the draft answers." }),
  }).pipe(
    $I.annoteSchema("OutboxDraftResponseSource", {
      description: "The message a reply or forward draft was created from, and which kind of response it is.",
    })
  )
) {}

/**
 * **Details**
 *
 * Its existence is what lets `send_draft` send the draft and `delete_draft`
 * delete it later. The
 * attachment digests are a record of what was attached; the send guard does
 * not read them, it hashes the stored bytes. `basis` holds the Graph items
 * the draft rested on, as observed when it was created; `get_draft` rechecks
 * them. A record written before pins existed has no `basis` key and decodes
 * with an empty basis. `responseTo` is present only for a reply or forward
 * draft; for one, `attachments` lists every stored file the server could
 * hash, the forwarded message's own files included.
 *
 * **Example** (Record a created draft)
 *
 * ```ts
 * import { OutboxDraftCreatedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxDraftCreatedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   attachments: [],
 *   auditId: "audit-1",
 *   bcc: [],
 *   cc: [],
 *   draftId: "message-id",
 *   subject: "Filing receipt",
 *   to: ["counsel@example.test"]
 * })
 * console.log(record._tag)
 * // "draft-created"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftCreatedRecord extends S.Opaque<OutboxDraftCreatedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("draft-created", {
    ...stamp,
    attachments: S.Array(OutboxAttachmentDigest).annotateKey({ description: "Files the server attached." }),
    basis: basisField,
    bcc: addresses("Blind-carbon-copy addresses."),
    cc: addresses("Carbon-copy addresses."),
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    internetMessageId: S.OptionFromOptionalKey(S.NonEmptyString)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({
        description:
          "RFC 5322 message id of the draft, when Graph returned one; finds the draft again after it moves to another folder.",
      }),
    responseTo: S.OptionFromOptionalKey(OutboxDraftResponseSource)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "The message the draft replies to or forwards; absent for a new message." }),
    subject: S.String.annotateKey({ description: "Draft subject." }),
    to: addresses("Primary recipient addresses."),
  }).pipe(
    $I.annoteSchema("OutboxDraftCreatedRecord", { description: "Audit record of a draft the outbox server created." })
  )
) {}

const replaced = <Schema extends S.Top>(schema: Schema, description: string) =>
  S.OptionFromOptionalKey(schema).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({ description });

/**
 * **Details**
 *
 * Only the fields the update replaced are present. The body itself is never
 * recorded; `bodyChanged` says whether the update replaced it.
 *
 * **Example** (Record a corrected subject)
 *
 * ```ts
 * import { OutboxDraftUpdatedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const record = OutboxDraftUpdatedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-11",
 *   bodyChanged: false,
 *   draftId: "message-id",
 *   subject: O.some("Filing receipt, corrected")
 * })
 * console.log(record._tag)
 * // "draft-updated"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftUpdatedRecord extends S.Opaque<OutboxDraftUpdatedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("draft-updated", {
    ...stamp,
    bcc: replaced(S.Array(S.String), "Replacement blind-carbon-copy addresses."),
    bodyChanged: S.Boolean.annotateKey({ description: "Whether the update replaced the body." }),
    cc: replaced(S.Array(S.String), "Replacement carbon-copy addresses."),
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    subject: replaced(S.String, "Replacement subject."),
    to: replaced(S.Array(S.String), "Replacement primary recipient addresses."),
  }).pipe(
    $I.annoteSchema("OutboxDraftUpdatedRecord", {
      description: "Audit record of a change the outbox server made to a draft it created.",
    })
  )
) {}

/**
 * **Example** (Record a deleted draft)
 *
 * ```ts
 * import { OutboxDraftDeletedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxDraftDeletedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-2",
 *   draftId: "message-id"
 * })
 * console.log(record._tag)
 * // "draft-deleted"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftDeletedRecord extends S.Opaque<OutboxDraftDeletedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("draft-deleted", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
  }).pipe(
    $I.annoteSchema("OutboxDraftDeletedRecord", { description: "Audit record of a draft the outbox server deleted." })
  )
) {}

/**
 * Audit record written and flushed before a send reaches Graph.
 *
 * **Example** (Record a send intent)
 *
 * ```ts
 * import { OutboxSendIntentRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxSendIntentRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   attachments: [],
 *   auditId: "audit-3",
 *   bcc: [],
 *   cc: [],
 *   draftId: "message-id",
 *   subject: "Filing receipt",
 *   to: ["counsel@example.test"]
 * })
 * console.log(record._tag)
 * // "send-intent"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxSendIntentRecord extends S.Opaque<OutboxSendIntentRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("send-intent", {
    ...stamp,
    attachments: S.Array(OutboxAttachmentDigest).annotateKey({
      description: "Attachments of the draft about to be sent: name, byte length and digest of the stored bytes.",
    }),
    bcc: addresses("Blind-carbon-copy addresses."),
    cc: addresses("Carbon-copy addresses."),
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    subject: S.String.annotateKey({ description: "Subject of the draft about to be sent." }),
    to: addresses("Primary recipient addresses."),
  }).pipe(
    $I.annoteSchema("OutboxSendIntentRecord", {
      description: "Audit record written before the outbox server asks Graph to send a draft.",
    })
  )
) {}

/**
 * **Example** (Record a refused send)
 *
 * ```ts
 * import { OutboxSendOutcomeRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxSendOutcomeRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-4",
 *   draftId: "message-id",
 *   mismatches: ["subject"],
 *   outcome: "refused"
 * })
 * console.log(record.outcome)
 * // "refused"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxSendOutcomeRecord extends S.Opaque<OutboxSendOutcomeRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("send-outcome", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    graphStatus: S.OptionFromOptionalKey(S.Int)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "HTTP status of a Graph rejection, when Graph answered." }),
    internetMessageId: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "RFC 2822 message id of the sent message, when known." }),
    mismatches: emptyByDefault(OutboxSendMismatchField, "Fields the guard found different; empty unless it refused."),
    outcome: OutboxSendOutcome.annotateKey({ description: "How the send ended." }),
  }).pipe(
    $I.annoteSchema("OutboxSendOutcomeRecord", { description: "Audit record of how a send through the outbox ended." })
  )
) {}

/**
 * **Details**
 *
 * Its existence is what lets `update_event` change the event later.
 *
 * **Example** (Record a created event)
 *
 * ```ts
 * import { OutboxEventCreatedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxEventCreatedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-5",
 *   eventId: "event-id",
 *   subject: "Response due"
 * })
 * console.log(record._tag)
 * // "event-created"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxEventCreatedRecord extends S.Opaque<OutboxEventCreatedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("event-created", {
    ...stamp,
    eventId: S.NonEmptyString.annotateKey({ description: "Graph id of the event." }),
    subject: S.String.annotateKey({ description: "Event subject." }),
  }).pipe(
    $I.annoteSchema("OutboxEventCreatedRecord", { description: "Audit record of an event the outbox server created." })
  )
) {}

/**
 * **Example** (Record an updated event)
 *
 * ```ts
 * import { OutboxEventUpdatedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxEventUpdatedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-6",
 *   eventId: "event-id"
 * })
 * console.log(record._tag)
 * // "event-updated"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxEventUpdatedRecord extends S.Opaque<OutboxEventUpdatedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("event-updated", {
    ...stamp,
    eventId: S.NonEmptyString.annotateKey({ description: "Graph id of the event." }),
    subject: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "New subject, when the update changed it." }),
  }).pipe(
    $I.annoteSchema("OutboxEventUpdatedRecord", { description: "Audit record of an event the outbox server updated." })
  )
) {}

/**
 * **Details**
 *
 * `sent`: the message is no longer a draft, because a person sent it from
 * Outlook. `missing`: the mailbox has no such message any more.
 *
 * **Example** (Guard a closing reason)
 *
 * ```ts
 * import { OutboxDraftClosedReason } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * console.log(OutboxDraftClosedReason.is.missing("missing"))
 * // true
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export const OutboxDraftClosedReason = LiteralKit(["sent", "missing"]).pipe(
  $I.annoteSchema("OutboxDraftClosedReason", { description: "Why check_drafts retired a draft." })
);

/**
 * **Example** (Type a closing reason)
 *
 * ```ts
 * import type { OutboxDraftClosedReason } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const reason: OutboxDraftClosedReason = "sent"
 * console.log(reason)
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export type OutboxDraftClosedReason = typeof OutboxDraftClosedReason.Type;

/**
 * **Details**
 *
 * Its existence, as the latest mark or clear record of the draft, is how the
 * server knows the category on the draft is one it added and may remove.
 * `fields` names the view fields that changed across the draft's pins; it is
 * empty when only a pinned item is gone.
 *
 * **Example** (Record a mark)
 *
 * ```ts
 * import { OutboxDraftBasisMarkedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const record = OutboxDraftBasisMarkedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-7",
 *   draftId: "message-id",
 *   fields: ["start"]
 * })
 * console.log(record._tag)
 * // "draft-basis-marked"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftBasisMarkedRecord extends S.Opaque<
  OutboxDraftBasisMarkedRecord,
  { readonly brand: unique symbol }
>()(
  S.TaggedStruct("draft-basis-marked", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    fields: S.Array(OutboxBasisChangedField).annotateKey({
      description: "View fields that changed across the draft's pins; empty when only a pinned item is gone.",
    }),
  }).pipe(
    $I.annoteSchema("OutboxDraftBasisMarkedRecord", {
      description: "Audit record of the stale-basis category being set on a draft.",
    })
  )
) {}

/**
 * **Example** (Record a clear)
 *
 * ```ts
 * import { OutboxDraftBasisClearedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const record = OutboxDraftBasisClearedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-8",
 *   draftId: "message-id"
 * })
 * console.log(record._tag)
 * // "draft-basis-cleared"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftBasisClearedRecord extends S.Opaque<
  OutboxDraftBasisClearedRecord,
  { readonly brand: unique symbol }
>()(
  S.TaggedStruct("draft-basis-cleared", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
  }).pipe(
    $I.annoteSchema("OutboxDraftBasisClearedRecord", {
      description: "Audit record of the stale-basis category being removed from a draft.",
    })
  )
) {}

/**
 * **Details**
 *
 * A closed draft is no longer checked. The attorney sends drafts from
 * Outlook, so this record is how the log learns that a draft left Drafts.
 *
 * **Example** (Record a closed draft)
 *
 * ```ts
 * import { OutboxDraftClosedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const record = OutboxDraftClosedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-9",
 *   draftId: "message-id",
 *   reason: "sent"
 * })
 * console.log(record.reason)
 * // "sent"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftClosedRecord extends S.Opaque<OutboxDraftClosedRecord, { readonly brand: unique symbol }>()(
  S.TaggedStruct("draft-closed", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft." }),
    reason: OutboxDraftClosedReason.annotateKey({ description: "Why the draft was retired." }),
  }).pipe(
    $I.annoteSchema("OutboxDraftClosedRecord", {
      description: "Audit record of check_drafts retiring a sent or missing draft.",
    })
  )
) {}

/**
 * Audit record of the RFC 5322 message id `check_drafts` learned for a
 * draft whose `draft-created` record has none.
 *
 * **Details**
 *
 * A draft recorded before message ids were stored learns its id the next
 * time `check_drafts` reads it, so it can still be found after it moves to
 * another folder.
 *
 * **Example** (Record a learned message id)
 *
 * ```ts
 * import { OutboxDraftIdentifiedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const record = OutboxDraftIdentifiedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-10",
 *   draftId: "message-id",
 *   internetMessageId: "<draft@example.test>"
 * })
 * console.log(record._tag)
 * // "draft-identified"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxDraftIdentifiedRecord extends S.Opaque<
  OutboxDraftIdentifiedRecord,
  { readonly brand: unique symbol }
>()(
  S.TaggedStruct("draft-identified", {
    ...stamp,
    draftId: S.NonEmptyString.annotateKey({ description: "Graph id of the draft, as recorded at creation." }),
    internetMessageId: S.NonEmptyString.annotateKey({ description: "RFC 5322 message id Graph returned for it." }),
  }).pipe(
    $I.annoteSchema("OutboxDraftIdentifiedRecord", {
      description: "Audit record of the message id check_drafts learned for a draft recorded without one.",
    })
  )
) {}

/**
 * **Example** (Match a record by tag)
 *
 * ```ts
 * import { OutboxAuditRecord, OutboxDraftDeletedRecord } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxDraftDeletedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-2",
 *   draftId: "message-id"
 * })
 * console.log(OutboxAuditRecord.guards["draft-deleted"](record))
 * // true
 * ```
 *
 * @category schemas
 * @since 0.1.0
 */
export const OutboxAuditRecord = S.Union([
  OutboxDraftCreatedRecord,
  OutboxDraftDeletedRecord,
  OutboxSendIntentRecord,
  OutboxSendOutcomeRecord,
  OutboxEventCreatedRecord,
  OutboxEventUpdatedRecord,
  OutboxDraftBasisMarkedRecord,
  OutboxDraftBasisClearedRecord,
  OutboxDraftClosedRecord,
  OutboxDraftIdentifiedRecord,
  OutboxDraftUpdatedRecord,
]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("OutboxAuditRecord", { description: "One versioned line of the outbox audit log." })
);

/**
 * **Example** (Read a record's tag)
 *
 * ```ts
 * import type { OutboxAuditRecord } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const tag = (record: OutboxAuditRecord) => record._tag
 * console.log(tag)
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export type OutboxAuditRecord = typeof OutboxAuditRecord.Type;

/**
 * A draft this server created and has not seen leave Drafts, with whether
 * the stale-basis category on it is one the server added.
 *
 * **Example** (Describe an open draft)
 *
 * ```ts
 * import { OutboxDraftCreatedRecord, OutboxOpenDraft } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const open = OutboxOpenDraft.make({
 *   basisMarked: false,
 *   created: OutboxDraftCreatedRecord.make({
 *     at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *     attachments: [],
 *     auditId: "audit-1",
 *     bcc: [],
 *     cc: [],
 *     draftId: "message-id",
 *     subject: "Filing receipt",
 *     to: ["counsel@example.test"]
 *   })
 * })
 * console.log(open.created.draftId)
 * // "message-id"
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export class OutboxOpenDraft extends S.Opaque<OutboxOpenDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    basisMarked: S.Boolean.annotateKey({
      description: "Whether the latest mark or clear record of the draft is a mark.",
    }),
    created: OutboxDraftCreatedRecord.annotateKey({ description: "The latest draft-created record of the draft." }),
    internetMessageId: S.OptionFromOptionalKey(S.NonEmptyString)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({
        description:
          "The draft's RFC 5322 message id: its draft-created record's own, else the latest one check_drafts learned.",
      }),
  }).pipe(
    $I.annoteSchema("OutboxOpenDraft", {
      description: "A draft the server created and has not seen deleted, sent or closed.",
    })
  )
) {}

const isDraftCreated = S.is(OutboxDraftCreatedRecord);
const isBasisMarked = S.is(OutboxDraftBasisMarkedRecord);
const isDraftIdentified = S.is(OutboxDraftIdentifiedRecord);
const isBasisCleared = S.is(OutboxDraftBasisClearedRecord);
const isDraftDeleted = S.is(OutboxDraftDeletedRecord);
const isDraftClosed = S.is(OutboxDraftClosedRecord);
const isSendOutcome = S.is(OutboxSendOutcomeRecord);

const isTerminal = (
  record: OutboxAuditRecord
): record is OutboxDraftDeletedRecord | OutboxDraftClosedRecord | OutboxSendOutcomeRecord =>
  isDraftDeleted(record) || isDraftClosed(record) || (isSendOutcome(record) && record.outcome === "sent");

const isMarkOrClear = (
  record: OutboxAuditRecord
): record is OutboxDraftBasisMarkedRecord | OutboxDraftBasisClearedRecord =>
  isBasisMarked(record) || isBasisCleared(record);

/**
 * The open drafts in a log, in the order of their latest `draft-created`
 * record.
 *
 * **Details**
 *
 * A draft is open while it has a `draft-created` record and no
 * `draft-deleted`, `draft-closed` or `sent` `send-outcome` record. Its
 * `basisMarked` flag is true when its latest `draft-basis-marked` or
 * `draft-basis-cleared` record is a mark. Its `internetMessageId` is the
 * `draft-created` record's own, else the latest `draft-identified` one.
 *
 * **Example** (A deleted draft is not open)
 *
 * ```ts
 * import { OutboxDraftCreatedRecord, OutboxDraftDeletedRecord, openOutboxDrafts } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime"
 *
 * const at = DateTime.makeUnsafe("2030-01-15T00:00:00Z")
 * const created = (draftId: string) =>
 *   OutboxDraftCreatedRecord.make({ at, attachments: [], auditId: "a", bcc: [], cc: [], draftId, subject: "S", to: [] })
 * const open = openOutboxDrafts([
 *   created("kept"),
 *   created("gone"),
 *   OutboxDraftDeletedRecord.make({ at, auditId: "b", draftId: "gone" })
 * ])
 * console.log(open.map((draft) => draft.created.draftId))
 * // ["kept"]
 * ```
 *
 * @category models
 * @since 0.1.0
 */
export const openOutboxDrafts = (records: ReadonlyArray<OutboxAuditRecord>): ReadonlyArray<OutboxOpenDraft> => {
  const closed = HashSet.fromIterable(A.map(A.filter(records, isTerminal), (record) => record.draftId));
  const marked = A.reduce(A.filter(records, isMarkOrClear), HashMap.empty<string, boolean>(), (states, record) =>
    HashMap.set(states, record.draftId, isBasisMarked(record))
  );
  const learned = A.reduce(A.filter(records, isDraftIdentified), HashMap.empty<string, string>(), (ids, record) =>
    HashMap.set(ids, record.draftId, record.internetMessageId)
  );
  return pipe(
    A.filter(records, isDraftCreated),
    A.reverse,
    A.dedupeWith((left, right) => left.draftId === right.draftId),
    A.reverse,
    A.filter((created) => !HashSet.has(closed, created.draftId)),
    A.map((created) =>
      OutboxOpenDraft.make({
        basisMarked: O.getOrElse(HashMap.get(marked, created.draftId), constFalse),
        created,
        internetMessageId: O.orElse(created.internetMessageId, () => HashMap.get(learned, created.draftId)),
      })
    )
  );
};

/**
 * **Example** (Guard an audit failure reason)
 *
 * ```ts
 * import { OutboxAuditErrorReason } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * console.log(OutboxAuditErrorReason.is.append("append"))
 * // true
 * ```
 *
 * @category errors
 * @since 0.1.0
 */
export const OutboxAuditErrorReason = LiteralKit(["directory", "append", "read"]).pipe(
  $I.annoteSchema("OutboxAuditErrorReason", { description: "Which outbox audit log step failed." })
);

/**
 * **Example** (Type an audit failure reason)
 *
 * ```ts
 * import type { OutboxAuditErrorReason } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const reason: OutboxAuditErrorReason = "append"
 * console.log(reason)
 * ```
 *
 * @category errors
 * @since 0.1.0
 */
export type OutboxAuditErrorReason = typeof OutboxAuditErrorReason.Type;

/**
 * **Example** (Construct an audit failure)
 *
 * ```ts
 * import { OutboxAuditError } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const error = OutboxAuditError.make({ message: "The audit record could not be appended.", reason: "append" })
 * console.log(error.reason)
 * // "append"
 * ```
 *
 * @category errors
 * @since 0.1.0
 */
export class OutboxAuditError extends S.TaggedError<OutboxAuditError, { readonly brand: unique symbol }>(
  $I`OutboxAuditError`
)(
  "OutboxAuditError",
  {
    message: S.String.annotateKey({ description: "Human-readable failure; never record content." }),
    reason: OutboxAuditErrorReason.annotateKey({ description: "Which step failed." }),
  },
  $I.annoteError<OutboxAuditError>("OutboxAuditError", {
    description: "Typed failure of the outbox audit log.",
  })
) {}

/**
 * Audit id generator service shape.
 *
 * **Example** (Name the generator method)
 *
 * ```ts
 * import type { OutboxAuditIdsShape } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const method: keyof OutboxAuditIdsShape = "next"
 * console.log(method)
 * ```
 *
 * @category services
 * @since 0.1.0
 */
export type OutboxAuditIdsShape = {
  readonly next: Effect.Effect<string>;
};

/**
 * Generates audit ids. Injectable so tests are deterministic.
 *
 * **Example** (Provide fixed audit ids)
 *
 * ```ts
 * import { OutboxAuditIds } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * const layer = Layer.succeed(OutboxAuditIds, OutboxAuditIds.of({ next: Effect.succeed("audit-1") }))
 * console.log(Layer.isLayer(layer))
 * // true
 * ```
 *
 * @category services
 * @since 0.1.0
 */
export class OutboxAuditIds extends Context.Service<OutboxAuditIds, OutboxAuditIdsShape>()($I`OutboxAuditIds`) {
  /**
   * Random 128-bit audit ids, hex encoded.
   *
   * **Example** (Use random audit ids)
   *
   * ```ts
   * import { OutboxAuditIds } from "@beep/m365-mcp/OutboxAuditLog"
   * import * as Layer from "effect/Layer";
   * console.log(Layer.isLayer(OutboxAuditIds.layer))
   * // true
   * ```
   *
   * @category layers
   * @since 0.1.0
   */
  static readonly layer: Layer.Layer<OutboxAuditIds, never, SecureRandom.SecureRandom> = Layer.effect(
    OutboxAuditIds,
    Effect.gen(function* () {
      const crypto = yield* SecureRandom.SecureRandom;
      return OutboxAuditIds.of({
        next: crypto.randomBytes(AUDIT_ID_BYTES).pipe(Effect.map(Hex.encode)),
      });
    })
  );
}

/**
 * Outbox audit log service shape.
 *
 * **Example** (Name an audit log method)
 *
 * ```ts
 * import type { OutboxAuditLogShape } from "@beep/m365-mcp/OutboxAuditLog"
 *
 * const method: keyof OutboxAuditLogShape = "append"
 * console.log(method)
 * ```
 *
 * @category services
 * @since 0.1.0
 */
export type OutboxAuditLogShape = {
  readonly append: (record: OutboxAuditRecord) => Effect.Effect<void, OutboxAuditError>;
  readonly createdDraft: (draftId: string) => Effect.Effect<O.Option<OutboxDraftCreatedRecord>, OutboxAuditError>;
  readonly hasCreatedDraft: (draftId: string) => Effect.Effect<boolean, OutboxAuditError>;
  readonly hasCreatedEvent: (eventId: string) => Effect.Effect<boolean, OutboxAuditError>;
  readonly openDrafts: Effect.Effect<ReadonlyArray<OutboxOpenDraft>, OutboxAuditError>;
  readonly nextAuditId: Effect.Effect<string>;
};

const AuditLine = S.fromJsonString(OutboxAuditRecord);
const encodeLine = S.encodeEffect(AuditLine);
const decodeLine = S.decodeUnknownOption(AuditLine);
const isEventCreated = S.is(OutboxEventCreatedRecord);

const failure = (reason: OutboxAuditErrorReason, message: string) => (): OutboxAuditError =>
  OutboxAuditError.make({ message, reason });

/**
 * File name of the monthly audit log that holds a record.
 *
 * **Example** (Name the file for a record)
 *
 * ```ts
 * import { OutboxDraftDeletedRecord, outboxAuditFileName } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as DateTime from "effect/DateTime";
 * const record = OutboxDraftDeletedRecord.make({
 *   at: DateTime.makeUnsafe("2030-01-15T00:00:00Z"),
 *   auditId: "audit-2",
 *   draftId: "message-id"
 * })
 * console.log(outboxAuditFileName(record))
 * // "2030-01.jsonl"
 * ```
 *
 * @category formatting
 * @since 0.1.0
 */
export const outboxAuditFileName = (record: OutboxAuditRecord): string =>
  `${record.at.pipe(DateTime.formatIso, Str.slice(0, MONTH_PREFIX_LENGTH))}${AUDIT_FILE_SUFFIX}`;

const makeLog = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const ids = yield* OutboxAuditIds;
  const gate = yield* Semaphore.make(1);

  yield* fs
    .makeDirectory(directory, { mode: AUDIT_DIRECTORY_MODE, recursive: true })
    .pipe(Effect.mapError(failure("directory", "The audit log directory could not be created.")));

  const appendLine = Effect.fnUntraced(function* (fileName: string, line: string) {
    const file = yield* fs.open(path.join(directory, fileName), { flag: "a", mode: AUDIT_FILE_MODE });
    yield* file.writeAll(textEncoder.encode(Line.frameAfterBreak([line])));
    yield* file.sync;
  }, Effect.scoped);

  const readRecords = Effect.fnUntraced(function* () {
    const names = yield* fs.readDirectory(directory);
    const texts = yield* Effect.forEach(
      pipe(A.filter(names, Str.endsWith(AUDIT_FILE_SUFFIX)), A.sort(Order.String)),
      (name) => fs.readFileString(path.join(directory, name)),
      { concurrency: 1 }
    );
    return pipe(
      texts,
      A.flatMap(Line.records),
      A.map((line) => decodeLine(line)),
      A.getSomes
    );
  });

  const fromRecords = <A>(read: (records: ReadonlyArray<OutboxAuditRecord>) => A) =>
    readRecords().pipe(
      Effect.mapBoth({ onFailure: failure("read", "The audit log could not be read."), onSuccess: read })
    );

  const hasRecord = (matches: (record: OutboxAuditRecord) => boolean) => fromRecords(A.some(matches));

  return OutboxAuditLog.of({
    append: Effect.fn("OutboxAuditLog.append")(function* (record) {
      yield* Effect.annotateCurrentSpan({ m365_outbox_audit_record: record._tag });
      const line = yield* encodeLine(record).pipe(
        Effect.mapError(failure("append", "The audit record could not be encoded."))
      );
      yield* gate
        .withPermits(1)(appendLine(outboxAuditFileName(record), line))
        .pipe(Effect.mapError(failure("append", "The audit record could not be appended.")));
    }),
    createdDraft: Effect.fn("OutboxAuditLog.createdDraft")((draftId) =>
      fromRecords(
        flow(
          A.filter(isDraftCreated),
          A.findLast((record) => record.draftId === draftId)
        )
      )
    ),
    hasCreatedDraft: Effect.fn("OutboxAuditLog.hasCreatedDraft")((draftId) =>
      hasRecord((record) => isDraftCreated(record) && record.draftId === draftId)
    ),
    hasCreatedEvent: Effect.fn("OutboxAuditLog.hasCreatedEvent")((eventId) =>
      hasRecord((record) => isEventCreated(record) && record.eventId === eventId)
    ),
    nextAuditId: ids.next,
    openDrafts: Effect.withSpan(fromRecords(openOutboxDrafts), "OutboxAuditLog.openDrafts"),
  });
});

/**
 * Append-only audit log of the outbox server.
 *
 * **Example** (Build the audit log layer)
 *
 * ```ts
 * import { OutboxAuditLog } from "@beep/m365-mcp/OutboxAuditLog"
 * import * as Layer from "effect/Layer";
 * const layer = OutboxAuditLog.layer("/var/lib/outbox/audit")
 * console.log(Layer.isLayer(layer))
 * // true
 * ```
 *
 * @category services
 * @since 0.1.0
 */
export class OutboxAuditLog extends Context.Service<OutboxAuditLog, OutboxAuditLogShape>()($I`OutboxAuditLog`) {
  /**
   * Build the audit log over a directory.
   *
   * **Details**
   *
   * The directory is created with mode 0700 when the layer is built, and the
   * layer fails when it cannot be. Each append opens the month's file in
   * append mode, writes a newline, the record's line and a newline, and
   * flushes them to disk before it returns. The leading newline keeps the
   * record on a line of its own when a crash left the file's last line
   * unterminated; readers skip empty lines and any line that does not
   * decode, so a torn write never blocks a later send. Appends are serialized.
   *
   * **Example** (Build the layer over a directory)
   *
   * ```ts
   * import { OutboxAuditLog } from "@beep/m365-mcp/OutboxAuditLog"
   * import * as Layer from "effect/Layer";
   * const layer = OutboxAuditLog.layer("/var/lib/outbox/audit")
   * console.log(Layer.isLayer(layer))
   * // true
   * ```
   *
   * @category layers
   * @since 0.1.0
   */
  static readonly layer = (
    directory: string
  ): Layer.Layer<OutboxAuditLog, OutboxAuditError, FileSystem.FileSystem | Path.Path | OutboxAuditIds> =>
    Layer.effect(OutboxAuditLog, makeLog(directory));
}
