/**
 * Schema-first tool declarations of the Microsoft 365 outbox server.
 *
 * **Details**
 *
 * Nine tools: prepare a new mail draft or a reply or forward draft; read,
 * change and delete a draft; check a send request; create and update a
 * calendar event; recheck every open draft. A draft can
 * be pinned to the Graph items it rests on, as the caller read them;
 * creation refuses a pin whose item changed since, `get_draft` reports later
 * changes, and `check_drafts` marks a stale draft with one Outlook category.
 * Sending is fail-closed while Graph's draft-send action cannot bind the
 * checked version. None takes a mailbox, and none takes attendees. `get_draft` reads any draft id; changing and
 * deleting are limited to drafts this server created, and updating an event to
 * events it created that have no attendee.
 *
 * @category tools
 * @since 0.1.0
 */

import { $M365McpId } from "@beep/identity/packages";
import {
  GraphBodyContentType,
  GraphPathSegment,
  M365DraftResponseKind,
  M365EventDraft,
  M365EventPatch,
  M365MailAddress,
  M365MailBody,
} from "@beep/m365";
import { annotateFourHints, destructiveWriteToolHints, FourHintAnnotations, readOnlyToolHints } from "@beep/mcp-kit";
import { LiteralKit } from "@beep/schema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { emptyByDefault } from "./internal/OutboxFields.ts";
import { OutboxAttachmentDigest } from "./OutboxAttachmentSource.ts";
import { OutboxDraftClosedReason, OutboxSendOutcome } from "./OutboxAuditLog.ts";
import { OutboxBasisPin, OutboxBasisPinRef, OutboxBasisReport, OutboxBasisVerdict } from "./OutboxBasis.ts";
import { OutboxSendExpectation, OutboxSendMismatchField } from "./OutboxSendGuard.ts";

const $I = $M365McpId.create("OutboxTools");

const draftId = GraphPathSegment.annotateKey({ description: "Graph id of the draft, as create_draft returned it." });

const basisPins = emptyByDefault(
  OutboxBasisPinRef,
  "Graph items the draft rests on: the calendar event a date came from, the message being answered. Give each its kind, its Graph id and the view you composed the draft from. For an event: subject, start and end (dateTime and timeZone exactly as Graph returned them with no time-zone preference, so UTC), isAllDay and isCancelled. For a message: its internetMessageId and, if you saw one, the internetMessageId of the newest later message from another sender as newestOtherReply (omit it when you saw none). The server reads each item itself and keeps its own read; if the item no longer matches your view, creation is refused with basis-changed naming the fields, and you should read the item again and redo the draft. get_draft reports when a pinned item changes later. Empty when the draft rests on nothing in Microsoft 365."
);

const attachmentPaths = emptyByDefault(
  S.NonEmptyString,
  "Absolute paths of files to attach. Each must be a regular file under a configured attachment root."
);

const webLink = S.OptionFromOptionalKey(S.String)
  .pipe(S.withConstructorDefault(Effect.succeedNone))
  .annotateKey({ description: "Outlook web URL of the draft." });

const unverifiedAttachmentCount = S.Natural.pipe(
  S.withConstructorDefault(Effect.succeed(0)),
  S.annotateKey({
    description:
      "Stored attachments that are not plain file attachments (an inline image of a quoted message, a forwarded item) and so were not hashed. They are not listed in attachments.",
  }),
  S.withDecodingDefaultTypeKey(Effect.succeed(0))
);

const additiveWriteToolHints = FourHintAnnotations.make({
  destructive: false,
  idempotent: false,
  openWorld: true,
  readOnly: false,
});

/**
 * **Example** (Construct a tool failure)
 *
 * ```ts
 * import { OutboxToolError } from "@beep/m365-mcp/OutboxTools"
 * import * as O from "effect/Option"
 *
 * const failure = OutboxToolError.make({
 *   message: "Attachment is outside the configured attachment roots: /etc/hosts",
 *   operation: "resolveAttachments",
 *   reason: O.some("outside-roots"),
 *   retryable: false,
 *   toolName: "m365_outbox_create_draft"
 * })
 * console.log(failure.retryable)
 * // false
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxToolError extends S.Opaque<OutboxToolError, { readonly brand: unique symbol }>()(
  S.Struct({
    message: S.NonEmptyString.annotateKey({
      description: "Human-readable failure message safe to return to an MCP tool caller.",
    }),
    operation: S.NonEmptyString.annotateKey({ description: "Step that failed." }),
    reason: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description:
        "Stable failure category: a driver error reason, an attachment refusal reason, or an audit failure reason.",
    }),
    retryable: S.Boolean.annotateKey({
      description: "Whether repeating the same tool call may reasonably succeed. Never true for a send.",
    }),
    toolName: S.NonEmptyString.annotateKey({ description: "MCP tool that returned the failure." }),
  }).pipe($I.annoteSchema("OutboxToolError", { description: "Structured Microsoft 365 outbox tool failure." }))
) {}

/**
 * **Example** (Prepare a draft with one attachment)
 *
 * ```ts
 * import { OutboxCreateDraftParams } from "@beep/m365-mcp/OutboxTools"
 *
 * const params = OutboxCreateDraftParams.make({
 *   attachmentPaths: ["/srv/outbox-staging/receipt.pdf"],
 *   body: "Please find the filing attached.",
 *   bodyType: "text",
 *   subject: "Filing receipt",
 *   to: ["counsel@example.test"]
 * })
 * console.log(params.cc.length)
 * // 0
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxCreateDraftParams extends S.Opaque<OutboxCreateDraftParams, { readonly brand: unique symbol }>()(
  S.Struct({
    attachmentPaths,
    basis: basisPins,
    bcc: emptyByDefault(M365MailAddress, "Blind-carbon-copy addresses."),
    body: S.String.annotateKey({ description: "Message body." }),
    bodyType: GraphBodyContentType.annotateKey({ description: "Body format: `text` or `html`." }),
    cc: emptyByDefault(M365MailAddress, "Carbon-copy addresses."),
    subject: S.NonEmptyString.annotateKey({ description: "Message subject." }),
    to: S.Array(M365MailAddress).annotateKey({ description: "Primary recipient addresses." }),
  }).pipe($I.annoteSchema("OutboxCreateDraftParams", { description: "Parameters for preparing a mail draft." }))
) {}

/**
 * Result of `m365_outbox_create_draft`.
 *
 * **Example** (Read a created draft result)
 *
 * ```ts
 * import { OutboxDraftCreated } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxDraftCreated.make({ attachments: [], draftId: "message-id" })
 * console.log(result.draftId)
 * // "message-id"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftCreated extends S.Opaque<OutboxDraftCreated, { readonly brand: unique symbol }>()(
  S.Struct({
    attachments: S.Array(OutboxAttachmentDigest).annotateKey({
      description: "Name, size and sha256 of each attached file. Restate these in send_draft's expect block.",
    }),
    basis: emptyByDefault(
      OutboxBasisPin,
      "Each pinned Graph item as the server observed it before creating the draft."
    ),
    draftId,
    webLink,
  }).pipe(
    $I.annoteSchema("OutboxDraftCreated", { description: "A prepared draft and the digests of its attachments." })
  )
) {}

/**
 * **Example** (Prepare a reply draft)
 *
 * ```ts
 * import { OutboxCreateReplyDraftParams } from "@beep/m365-mcp/OutboxTools"
 *
 * const params = OutboxCreateReplyDraftParams.make({
 *   comment: "Thank you, received.",
 *   kind: "reply",
 *   messageId: "source-message-id"
 * })
 * console.log(params.to.length)
 * // 0
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxCreateReplyDraftParams extends S.Opaque<
  OutboxCreateReplyDraftParams,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    attachmentPaths,
    basis: basisPins,
    comment: S.String.annotateKey({
      description:
        "Text placed above the quoted original. Microsoft 365 keeps the original message below it; the original is not passed in and cannot be changed here.",
    }),
    kind: M365DraftResponseKind.annotateKey({
      description:
        "reply answers the sender, reply-all answers the sender and every other recipient, forward passes the message and its attachments on to the addresses in to.",
    }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the message to reply to or forward." }),
    to: emptyByDefault(
      M365MailAddress,
      "Recipients of a forward; required for forward. Leave empty for reply and reply-all: Microsoft 365 addresses those itself, and the call is refused otherwise."
    ),
  }).pipe(
    $I.annoteSchema("OutboxCreateReplyDraftParams", {
      description: "Parameters for preparing a reply, reply-all or forward draft from an existing message.",
    })
  )
) {}

/**
 * Result of `m365_outbox_create_reply_draft`.
 *
 * **Example** (Read a created reply draft result)
 *
 * ```ts
 * import { OutboxReplyDraftCreated } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxReplyDraftCreated.make({
 *   attachments: [],
 *   cc: [],
 *   draftId: "message-id",
 *   subject: "RE: Filing receipt",
 *   to: ["counsel@example.test"]
 * })
 * console.log(result.unverifiedAttachmentCount)
 * // 0
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxReplyDraftCreated extends S.Opaque<OutboxReplyDraftCreated, { readonly brand: unique symbol }>()(
  S.Struct({
    attachments: S.Array(OutboxAttachmentDigest).annotateKey({
      description:
        "Name, size and sha256 of every plain file attachment the draft stores: the files attached by this call and, for a forward, the forwarded message's own files.",
    }),
    basis: emptyByDefault(
      OutboxBasisPin,
      "Each pinned Graph item as the server observed it before creating the draft."
    ),
    cc: S.Array(S.String).annotateKey({ description: "Carbon-copy addresses Microsoft 365 put on the draft." }),
    draftId,
    subject: S.String.annotateKey({ description: "Subject Microsoft 365 gave the draft." }),
    to: S.Array(S.String).annotateKey({ description: "Primary recipient addresses Microsoft 365 put on the draft." }),
    unverifiedAttachmentCount,
    webLink,
  }).pipe(
    $I.annoteSchema("OutboxReplyDraftCreated", {
      description: "A prepared reply or forward draft as the mailbox stores it.",
    })
  )
) {}

const replacement = <Schema extends S.Top>(schema: Schema, description: string) =>
  S.OptionFromOptionalKey(schema).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({ description });

/**
 * **Example** (Correct a draft's subject)
 *
 * ```ts
 * import { OutboxUpdateDraftParams } from "@beep/m365-mcp/OutboxTools"
 * import * as O from "effect/Option"
 *
 * const params = OutboxUpdateDraftParams.make({
 *   draftId: "message-id",
 *   subject: O.some("Filing receipt, corrected")
 * })
 * console.log(O.isNone(params.body))
 * // true
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxUpdateDraftParams extends S.Opaque<OutboxUpdateDraftParams, { readonly brand: unique symbol }>()(
  S.Struct({
    bcc: replacement(S.Array(M365MailAddress), "Replacement blind-carbon-copy list; an empty list clears it."),
    body: replacement(
      M365MailBody,
      "Replacement body with its format. Refused for a reply or forward draft, where it would erase the quoted original."
    ),
    cc: replacement(S.Array(M365MailAddress), "Replacement carbon-copy list; an empty list clears it."),
    draftId,
    subject: replacement(S.NonEmptyString, "Replacement subject."),
    to: replacement(S.Array(M365MailAddress), "Replacement primary recipient list; an empty list clears it."),
  }).pipe(
    $I.annoteSchema("OutboxUpdateDraftParams", {
      description: "A draft id and the fields to replace; absent fields are left as they are.",
    })
  )
) {}

/**
 * Result of `m365_outbox_update_draft`: the changed draft's recipients and subject as stored.
 *
 * **Example** (Read an updated draft result)
 *
 * ```ts
 * import { OutboxDraftUpdated } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxDraftUpdated.make({
 *   bcc: [],
 *   cc: [],
 *   draftId: "message-id",
 *   subject: "Filing receipt, corrected",
 *   to: ["counsel@example.test"]
 * })
 * console.log(result.subject)
 * // "Filing receipt, corrected"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftUpdated extends S.Opaque<OutboxDraftUpdated, { readonly brand: unique symbol }>()(
  S.Struct({
    bcc: S.Array(S.String).annotateKey({ description: "Blind-carbon-copy addresses as stored after the change." }),
    cc: S.Array(S.String).annotateKey({ description: "Carbon-copy addresses as stored after the change." }),
    draftId,
    subject: S.String.annotateKey({ description: "Subject as stored after the change." }),
    to: S.Array(S.String).annotateKey({ description: "Primary recipient addresses as stored after the change." }),
    webLink,
  }).pipe($I.annoteSchema("OutboxDraftUpdated", { description: "A changed draft's recipients and subject." }))
) {}

/**
 * Parameters of the tools that address one draft by id.
 *
 * **Example** (Address a draft)
 *
 * ```ts
 * import { OutboxDraftRef } from "@beep/m365-mcp/OutboxTools"
 *
 * const params = OutboxDraftRef.make({ draftId: "message-id" })
 * console.log(params.draftId)
 * // "message-id"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftRef extends S.Opaque<OutboxDraftRef, { readonly brand: unique symbol }>()(
  S.Struct({ draftId }).pipe($I.annoteSchema("OutboxDraftRef", { description: "A draft addressed by its Graph id." }))
) {}

/**
 * Result of `m365_outbox_get_draft`: the draft as stored, without its body.
 *
 * **Example** (Read a draft view)
 *
 * ```ts
 * import { OutboxBasisReport } from "@beep/m365-mcp/OutboxBasis"
 * import { OutboxDraftView } from "@beep/m365-mcp/OutboxTools"
 *
 * const view = OutboxDraftView.make({
 *   attachments: [],
 *   basis: OutboxBasisReport.make({ pins: [], verdict: "unpinned" }),
 *   bcc: [],
 *   bodyLength: 31,
 *   cc: [],
 *   draftId: "message-id",
 *   isDraft: true,
 *   subject: "Filing receipt",
 *   to: ["counsel@example.test"]
 * })
 * console.log(view.isDraft)
 * // true
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftView extends S.Opaque<OutboxDraftView, { readonly brand: unique symbol }>()(
  S.Struct({
    attachments: S.Array(OutboxAttachmentDigest).annotateKey({
      description: "Plain file attachments as stored: name, byte length and sha256 of the stored bytes.",
    }),
    basis: OutboxBasisReport.annotateKey({
      description:
        "Each pin recorded by create_draft, rechecked now, and the verdict: unpinned, pinned-current, pinned-stale (a pinned item changed or is gone; review the draft) or pinned-unverified (a pinned item could not be read).",
    }),
    bcc: S.Array(S.String).annotateKey({ description: "Blind-carbon-copy addresses as stored." }),
    bodyLength: S.Natural.annotateKey({
      description: "Length of the stored body in characters; the body is not returned.",
    }),
    cc: S.Array(S.String).annotateKey({ description: "Carbon-copy addresses as stored." }),
    draftId,
    isDraft: S.Boolean.annotateKey({ description: "False once the message has been sent." }),
    subject: S.String.annotateKey({ description: "Subject as stored." }),
    to: S.Array(S.String).annotateKey({ description: "Primary recipient addresses as stored." }),
    unverifiedAttachmentCount,
    webLink,
  }).pipe($I.annoteSchema("OutboxDraftView", { description: "A stored draft's recipients, subject and attachments." }))
) {}

/**
 * **Example** (Send a draft with its expectation)
 *
 * ```ts
 * import { OutboxSendExpectation } from "@beep/m365-mcp/OutboxSendGuard"
 * import { OutboxSendDraftParams } from "@beep/m365-mcp/OutboxTools"
 *
 * const params = OutboxSendDraftParams.make({
 *   draftId: "message-id",
 *   expect: OutboxSendExpectation.make({
 *     attachments: [],
 *     bcc: [],
 *     cc: [],
 *     subject: "Filing receipt",
 *     to: ["counsel@example.test"]
 *   })
 * })
 * console.log(params.expect.subject)
 * // "Filing receipt"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxSendDraftParams extends S.Opaque<OutboxSendDraftParams, { readonly brand: unique symbol }>()(
  S.Struct({
    draftId,
    expect: OutboxSendExpectation.annotateKey({
      description: "The exact recipients, subject and attachments this send must deliver.",
    }),
  }).pipe($I.annoteSchema("OutboxSendDraftParams", { description: "Parameters for sending a draft." }))
) {}

/**
 * Result of `m365_outbox_send_draft`.
 *
 * **Example** (Read a refused send)
 *
 * ```ts
 * import { OutboxSendResult } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxSendResult.make({
 *   auditId: "audit-4",
 *   auditRecorded: true,
 *   mismatches: ["subject"],
 *   outcome: "refused"
 * })
 * console.log(result.outcome)
 * // "refused"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxSendResult extends S.Opaque<OutboxSendResult, { readonly brand: unique symbol }>()(
  S.Struct({
    auditId: S.NonEmptyString.annotateKey({ description: "Id of this send's audit records." }),
    auditRecorded: S.Boolean.annotateKey({
      description: "False when the outcome record could not be appended to the audit log.",
    }),
    mismatches: emptyByDefault(
      OutboxSendMismatchField,
      "When refused: differing draft fields, `not-created-here`, or `version-unbound` when a matching draft cannot be sent atomically."
    ),
    outcome: OutboxSendOutcome.annotateKey({
      description:
        "`sent`: Graph accepted the send. `refused`: nothing was sent. `unknown`: the send may or may not have happened; call get_draft (a draft that is gone was probably sent: confirm in Sent Items) and do not send again blindly.",
    }),
  }).pipe($I.annoteSchema("OutboxSendResult", { description: "How a send ended, with its audit id." }))
) {}

/**
 * Result of `m365_outbox_create_event`.
 *
 * **Example** (Read a created event result)
 *
 * ```ts
 * import { OutboxEventCreated } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxEventCreated.make({ eventId: "event-id" })
 * console.log(result.eventId)
 * // "event-id"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxEventCreated extends S.Opaque<OutboxEventCreated, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: GraphPathSegment.annotateKey({ description: "Graph id of the event." }),
    webLink: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Outlook web URL of the event." }),
  }).pipe($I.annoteSchema("OutboxEventCreated", { description: "A created calendar event." }))
) {}

/**
 * Parameters of `m365_outbox_update_event`: the event id and the fields to
 * change.
 *
 * **Example** (Change an event's subject)
 *
 * ```ts
 * import { OutboxUpdateEventParams } from "@beep/m365-mcp/OutboxTools"
 * import * as O from "effect/Option"
 *
 * const params = OutboxUpdateEventParams.make({ eventId: "event-id", subject: O.some("Response due (confirmed)") })
 * console.log(params.eventId)
 * // "event-id"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxUpdateEventParams extends S.Opaque<OutboxUpdateEventParams, { readonly brand: unique symbol }>()(
  S.Struct({
    ...M365EventPatch.fields,
    eventId: GraphPathSegment.annotateKey({ description: "Graph id of the event to change." }),
  }).pipe(
    $I.annoteSchema("OutboxUpdateEventParams", {
      description: "An event id and the fields to change; absent fields are left as they are.",
    })
  )
) {}

/**
 * Result of `m365_outbox_update_event`.
 *
 * **Example** (Read an updated event result)
 *
 * ```ts
 * import { OutboxEventUpdated } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxEventUpdated.make({ eventId: "event-id" })
 * console.log(result.eventId)
 * // "event-id"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxEventUpdated extends S.Opaque<OutboxEventUpdated, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: GraphPathSegment.annotateKey({ description: "Graph id of the event." }),
  }).pipe($I.annoteSchema("OutboxEventUpdated", { description: "An updated calendar event." }))
) {}

/**
 * The Outlook category `check_drafts` sets on a draft whose basis changed.
 *
 * **Details**
 *
 * The attorney reads this label in the Drafts folder, so it says what to do.
 * Its colour comes from a category of the same name created once by hand in
 * the attorney's Outlook; the server only writes the name.
 *
 * **Example** (Read the category name)
 *
 * ```ts
 * import { OUTBOX_BASIS_STALE_CATEGORY } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OUTBOX_BASIS_STALE_CATEGORY)
 * // "Draft - recheck before sending"
 * ```
 *
 * @category constants
 * @since 0.1.0
 */
export const OUTBOX_BASIS_STALE_CATEGORY = "Draft - recheck before sending";

/**
 * **Details**
 *
 * `set`: the category was added. `cleared`: the category this server added
 * was removed. `already-set`: the draft is stale and already carries it.
 * `none`: no category was written. `failed`: nothing was set, because the
 * mark record could not be appended or the category write was refused or
 * failed; the next call retries. `cleared-unrecorded`: the category was
 * removed but its record could not be appended, even on a retry; the next
 * call records it.
 *
 * **Example** (Guard a mark outcome)
 *
 * ```ts
 * import { OutboxDraftMarkOutcome } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxDraftMarkOutcome.is["already-set"]("already-set"))
 * // true
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export const OutboxDraftMarkOutcome = LiteralKit([
  "set",
  "cleared",
  "already-set",
  "none",
  "failed",
  "cleared-unrecorded",
]).pipe(
  $I.annoteSchema("OutboxDraftMarkOutcome", {
    description: "What check_drafts did to the stale-basis category of one draft.",
  })
);

/**
 * **Example** (Type a mark outcome)
 *
 * ```ts
 * import type { OutboxDraftMarkOutcome } from "@beep/m365-mcp/OutboxTools"
 *
 * const outcome: OutboxDraftMarkOutcome = "set"
 * console.log(outcome)
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export type OutboxDraftMarkOutcome = typeof OutboxDraftMarkOutcome.Type;

const recordedDraftId = S.NonEmptyString.annotateKey({
  description: "Graph id of the draft as the audit log recorded it, reported even when it is not a valid Graph path.",
});

const recordedSubject = S.String.annotateKey({
  description: "Subject as this server recorded it when it created the draft; never read from the mailbox.",
});

/**
 * **Example** (Read a checked draft)
 *
 * ```ts
 * import { OutboxDraftCheck } from "@beep/m365-mcp/OutboxTools"
 *
 * const check = OutboxDraftCheck.make({ draftId: "message-id", mark: "set", subject: "Filing receipt", verdict: "pinned-stale" })
 * console.log(check.mark)
 * // "set"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftCheck extends S.Opaque<OutboxDraftCheck, { readonly brand: unique symbol }>()(
  S.Struct({
    draftId: recordedDraftId,
    markFailure: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description:
        "Why nothing was set or cleared when mark is failed: audit (the record could not be appended), changed-since-read (the draft was edited after it was read), no-change-key, or a driver failure reason.",
    }),
    mark: OutboxDraftMarkOutcome.annotateKey({ description: "What was done to the stale-basis category." }),
    subject: recordedSubject,
    verdict: OutboxBasisVerdict.annotateKey({ description: "Basis verdict of the draft now." }),
  }).pipe($I.annoteSchema("OutboxDraftCheck", { description: "One open draft as check_drafts found it." }))
) {}

/**
 * A draft `check_drafts` retired because it was sent or is missing.
 *
 * **Example** (Read a closed draft)
 *
 * ```ts
 * import { OutboxDraftClosed } from "@beep/m365-mcp/OutboxTools"
 *
 * const closed = OutboxDraftClosed.make({ draftId: "message-id", reason: "sent", recorded: true, subject: "Filing receipt" })
 * console.log(closed.reason)
 * // "sent"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftClosed extends S.Opaque<OutboxDraftClosed, { readonly brand: unique symbol }>()(
  S.Struct({
    draftId: recordedDraftId,
    reason: OutboxDraftClosedReason.annotateKey({
      description: "`sent`: no longer a draft. `missing`: no such message in the mailbox.",
    }),
    recorded: S.Boolean.annotateKey({
      description: "False when the closing record could not be appended; the draft is checked again next call.",
    }),
    subject: recordedSubject,
  }).pipe($I.annoteSchema("OutboxDraftClosed", { description: "A draft check_drafts retired." }))
) {}

/**
 * A draft `check_drafts` could not read this time.
 *
 * **Example** (Read an unreadable draft)
 *
 * ```ts
 * import { OutboxDraftUnreadable } from "@beep/m365-mcp/OutboxTools"
 *
 * const unreadable = OutboxDraftUnreadable.make({ draftId: "message-id", reason: "throttled", subject: "Filing receipt" })
 * console.log(unreadable.reason)
 * // "throttled"
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftUnreadable extends S.Opaque<OutboxDraftUnreadable, { readonly brand: unique symbol }>()(
  S.Struct({
    draftId: recordedDraftId,
    reason: S.NonEmptyString.annotateKey({ description: "Redacted reason the draft could not be read." }),
    subject: recordedSubject,
  }).pipe(
    $I.annoteSchema("OutboxDraftUnreadable", {
      description: "A draft check_drafts could not read; nothing was marked, cleared or closed.",
    })
  )
) {}

const verdictCount = (description: string) => S.Natural.annotateKey({ description });

/**
 * Result of `m365_outbox_check_drafts`.
 *
 * **Example** (Read an empty check)
 *
 * ```ts
 * import { OutboxDraftsChecked } from "@beep/m365-mcp/OutboxTools"
 *
 * const result = OutboxDraftsChecked.make({
 *   closed: [],
 *   counts: { "pinned-current": 0, "pinned-stale": 0, "pinned-unverified": 0, unpinned: 0 },
 *   drafts: [],
 *   unreadable: []
 * })
 * console.log(result.drafts.length)
 * // 0
 * ```
 *
 * @category tool-schemas
 * @since 0.1.0
 */
export class OutboxDraftsChecked extends S.Opaque<OutboxDraftsChecked, { readonly brand: unique symbol }>()(
  S.Struct({
    closed: S.Array(OutboxDraftClosed).annotateKey({
      description: "Drafts found sent or missing; they are retired and not checked again.",
    }),
    counts: S.Struct({
      "pinned-current": verdictCount("Checked drafts whose pinned items are as they were."),
      "pinned-stale": verdictCount("Checked drafts with a pinned item that changed or is gone."),
      "pinned-unverified": verdictCount("Checked drafts with a pinned item that could not be read."),
      unpinned: verdictCount("Checked drafts created without pins."),
    }).annotateKey({ description: "Checked drafts per basis verdict." }),
    drafts: S.Array(OutboxDraftCheck).annotateKey({
      description: "Every open draft that was read, with its verdict and what was done to its category.",
    }),
    unreadable: S.Array(OutboxDraftUnreadable).annotateKey({
      description: "Drafts that could not be read this time; they are checked again next call.",
    }),
  }).pipe(
    $I.annoteSchema("OutboxDraftsChecked", {
      description: "What check_drafts found for every unsent draft this server created.",
    })
  )
) {}

/**
 * Prepares a mail draft with attachments. Sends nothing.
 *
 * **Example** (Read the create draft tool name)
 *
 * ```ts
 * import { OutboxCreateDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxCreateDraftTool.name)
 * // "m365_outbox_create_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxCreateDraftTool = annotateFourHints(
  Tool.make("m365_outbox_create_draft", {
    description:
      "Prepare a mail draft in the configured mailbox's Drafts folder, with files attached from absolute local paths under the configured attachment roots. This does not send anything. Automated draft sending is currently disabled because Graph cannot bind the send to the checked draft version. Returns the draft id and the name, size and sha256 of each attachment. The attachments are read back and compared with the local files; if an attachment fails or does not round-trip, the draft is deleted and the call fails. Pass basis to pin the draft to the calendar events and messages it was written from, each with the view you read: each one is read before the draft is created, and a pin that cannot be read (basis-unreadable), names a recurring series master (basis-series-master) or no longer matches your view (basis-changed) refuses the call and creates nothing.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxCreateDraftParams,
    success: OutboxDraftCreated,
  }),
  additiveWriteToolHints
);

/**
 * Prepares a reply, reply-all or forward draft. Sends nothing.
 *
 * **Example** (Read the create reply draft tool name)
 *
 * ```ts
 * import { OutboxCreateReplyDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxCreateReplyDraftTool.name)
 * // "m365_outbox_create_reply_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxCreateReplyDraftTool = annotateFourHints(
  Tool.make("m365_outbox_create_reply_draft", {
    description:
      "Prepare a reply, reply-all or forward draft from a message in the configured mailbox. Microsoft 365 builds the draft: it sets the subject, quotes the original below your comment, keeps the conversation thread, addresses a reply or reply-all itself, and carries the original's attachments on a forward. This does not send anything, and automated draft sending is disabled. Give to only for a forward; a reply or reply-all with to, or a forward without it, is refused before anything is created. Files from attachmentPaths are attached, read back and compared with the local files; if one fails or does not round-trip, the draft is deleted and the call fails. Returns the draft id, the subject and recipients Microsoft 365 set, the name, size and sha256 of every plain file attachment the draft stores, and unverifiedAttachmentCount for stored attachments that could not be hashed (inline images, forwarded items). Pass basis exactly as for create_draft; pinning the message you are answering lets get_draft and check_drafts report a later reply from someone else.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxCreateReplyDraftParams,
    success: OutboxReplyDraftCreated,
  }),
  additiveWriteToolHints
);

/**
 * Replaces the subject, body or recipients of a draft this server created.
 *
 * **Example** (Read the update draft tool name)
 *
 * ```ts
 * import { OutboxUpdateDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxUpdateDraftTool.name)
 * // "m365_outbox_update_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxUpdateDraftTool = annotateFourHints(
  Tool.make("m365_outbox_update_draft", {
    description:
      "Replace the subject, body or recipient lists of a draft that this server created and that is still a draft. Absent fields are left as they are; a recipient list you give replaces the whole list, and an empty list clears it. Any other message is refused with reason not-created-here, a sent message with not-a-draft, and a call that names no field with nothing-to-change. The body of a reply or forward draft cannot be replaced here (reply-body), because that would erase the quoted original: delete the draft and create it again with a new comment. The change is made only if the draft is as this call read it; if it was edited in between (for example in Outlook) the call fails with changed-since-read and nothing is changed, so read it again with get_draft. Attachments are not changed by this tool. Nothing is sent.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxUpdateDraftParams,
    success: OutboxDraftUpdated,
  }),
  additiveWriteToolHints
);

/**
 * Reads a draft's recipients, subject and attachments as stored.
 *
 * **Example** (Read the get draft tool name)
 *
 * ```ts
 * import { OutboxGetDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxGetDraftTool.name)
 * // "m365_outbox_get_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxGetDraftTool = annotateFourHints(
  Tool.make("m365_outbox_get_draft", {
    description:
      "Read a draft as the mailbox stores it: whether it is still a draft, its recipients, subject and attachments (name, size and sha256 of the stored bytes, downloaded and hashed on each call; attachments that are not plain files, such as an inline image of a quoted message, are counted in unverifiedAttachmentCount and not listed). The body is not returned, only its length. The basis report rechecks every item the draft was pinned to when this server created it and gives a verdict: unpinned, pinned-current, pinned-stale (review the draft before it is sent) or pinned-unverified (a pinned item could not be read). This reads any draft id in the mailbox; only a draft created by this server can be changed or deleted through this server. Automated sending is disabled.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxDraftRef,
    success: OutboxDraftView,
  }),
  readOnlyToolHints
);

/**
 * Deletes a draft this server created.
 *
 * **Example** (Read the delete draft tool name)
 *
 * ```ts
 * import { OutboxDeleteDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxDeleteDraftTool.name)
 * // "m365_outbox_delete_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxDeleteDraftTool = annotateFourHints(
  Tool.make("m365_outbox_delete_draft", {
    description:
      "Delete a draft that this server created and that is still a draft. Outlook moves it to Deleted Items. Any other message is refused.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxDraftRef,
    success: OutboxDraftRef,
  }),
  destructiveWriteToolHints
);

/**
 * Sends a stored draft after checking it against the caller's expectation.
 * The only tool that sends mail.
 *
 * **Example** (Read the send draft tool name)
 *
 * ```ts
 * import { OutboxSendDraftTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxSendDraftTool.name)
 * // "m365_outbox_send_draft"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxSendDraftTool = annotateFourHints(
  Tool.make("m365_outbox_send_draft", {
    description:
      "SENDING DISABLED. Graph's send-draft action accepts only a mutable message id and cannot bind the checked draft version. This tool still checks the draft and records a refusal, but never calls Graph's send action. A matching draft returns outcome refused with version-unbound. Other mismatches are reported as before. A person can review and send the draft in Outlook. Every call is written to a local audit log.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxSendDraftParams,
    success: OutboxSendResult,
  }),
  destructiveWriteToolHints
);

/**
 * Creates a calendar event without attendees.
 *
 * **Example** (Read the create event tool name)
 *
 * ```ts
 * import { OutboxCreateEventTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxCreateEventTool.name)
 * // "m365_outbox_create_event"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxCreateEventTool = annotateFourHints(
  Tool.make("m365_outbox_create_event", {
    description:
      "Create an event in the configured mailbox's default calendar. Every date-time needs an explicit time zone; there is no default. Attendees are not accepted, so no invitation is ever mailed.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: M365EventDraft,
    success: OutboxEventCreated,
  }),
  additiveWriteToolHints
);

/**
 * Updates fields of a calendar event this server created, when the event has
 * no attendee.
 *
 * **Example** (Read the update event tool name)
 *
 * ```ts
 * import { OutboxUpdateEventTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxUpdateEventTool.name)
 * // "m365_outbox_update_event"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxUpdateEventTool = annotateFourHints(
  Tool.make("m365_outbox_update_event", {
    description:
      "Change fields of an event that this server's create_event created and that has no attendees. Any other event is refused with reason not-created-here, and an event that has gained attendees (for example in Outlook) is refused with reason has-attendees, because Microsoft 365 mails attendees when a meeting changes; nothing is changed in either case. Absent fields are left as they are; categories replaces the whole category list. Attendees are not accepted.",
    failure: OutboxToolError,
    failureMode: "return",
    parameters: OutboxUpdateEventParams,
    success: OutboxEventUpdated,
  }),
  additiveWriteToolHints
);

/**
 * Rechecks every unsent draft this server created and sets or clears the
 * stale-basis category on it.
 *
 * **Example** (Read the check drafts tool name)
 *
 * ```ts
 * import { OutboxCheckDraftsTool } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(OutboxCheckDraftsTool.name)
 * // "m365_outbox_check_drafts"
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxCheckDraftsTool = annotateFourHints(
  Tool.make("m365_outbox_check_drafts", {
    description: `Recheck every unsent draft this server created against the calendar events and messages it was pinned to, and mark it in Outlook: a draft whose basis changed gets the category "${OUTBOX_BASIS_STALE_CATEGORY}", and the category this server set is removed once the basis is current again (if the local audit log keeps failing, a set is not attempted and a removal is reported as cleared-unrecorded). A draft whose pinned item could not be read keeps its category as it is; an unpinned draft is never touched. Categories a person added are kept, and no subject or body is changed. A draft moved to another folder is found again by its message id, while one deleted in Outlook counts as missing; drafts found sent or missing are reported and retired. The mark is advisory: Outlook's Send is not blocked, and a draft that changes between calls is marked only on the next call. Call this before preparing or reviewing outbox drafts; use get_draft for one draft's per-pin detail.`,
    failure: OutboxToolError,
    failureMode: "return",
    success: OutboxDraftsChecked,
  }),
  additiveWriteToolHints
);

/**
 * The Microsoft 365 outbox toolkit.
 *
 * **Example** (Count the outbox tools)
 *
 * ```ts
 * import { OutboxToolkit } from "@beep/m365-mcp/OutboxTools"
 *
 * console.log(Object.keys(OutboxToolkit.tools).length)
 * // 9
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export const OutboxToolkit = Toolkit.make(
  OutboxCreateDraftTool,
  OutboxCreateReplyDraftTool,
  OutboxGetDraftTool,
  OutboxUpdateDraftTool,
  OutboxDeleteDraftTool,
  OutboxSendDraftTool,
  OutboxCreateEventTool,
  OutboxUpdateEventTool,
  OutboxCheckDraftsTool
);

/**
 * The Microsoft 365 outbox toolkit type.
 *
 * **Example** (Type the toolkit value)
 *
 * ```ts
 * import { OutboxToolkit } from "@beep/m365-mcp/OutboxTools"
 *
 * const toolkit: OutboxToolkit = OutboxToolkit
 * console.log(Object.keys(toolkit.tools).includes("m365_outbox_send_draft"))
 * // true
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export type OutboxToolkit = typeof OutboxToolkit;
