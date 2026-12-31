import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"
import { StoredMailboxIdentity } from "@beep/shared-domain/identity/StoredIdentity"

const optionalText = S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone))
const optionalMessageId = S.OptionFromOptionalKey(S.NonEmptyString).pipe(S.withConstructorDefault(Effect.succeedNone))
const optionalSize = S.OptionFromOptionalKey(S.Natural).pipe(S.withConstructorDefault(Effect.succeedNone))

/**
 * Reference to one attachment of a mailbox message (metadata only).
 *
 * **Example** (Make an attachment reference)
 *
 * ```ts
 * import { DocketAttachmentRef } from "@beep/intake-domain";
 *
 * console.log(DocketAttachmentRef.make({ attachmentId: "attachment-1" }).attachmentId); // "attachment-1"
 * ```
 *
 * @category value-objects
 */
export class DocketAttachmentRef extends S.Opaque<DocketAttachmentRef, { readonly brand: unique symbol }>()(
  S.Struct({
    attachmentId: S.NonEmptyString.annotateKey({ description: "Provider id of the attachment." }),
    contentType: optionalText.annotateKey({ description: "MIME type reported by the mailbox." }),
    name: optionalText.annotateKey({ description: "File name reported by the mailbox." }),
    sizeBytes: optionalSize.annotateKey({ description: "Size in bytes reported by the mailbox." })
  }).annotate({
    description: "Metadata reference to one message attachment.",
    ...StoredMailboxIdentity.DocketAttachmentRef
  })
) {}

/**
 * **Details**
 *
 * `mailbox` is anywhere a message normally sits. `junk` and `deleted` are the
 * Junk Email and Deleted Items folders: mail there is still processed, because
 * a deadline that a filter or a stray click put away is still a deadline, and
 * every entry written for it says where it was found.
 *
 * **Example** (Guard a source folder)
 *
 * ```ts
 * import { DocketSourceFolder } from "@beep/intake-domain";
 *
 * console.log(DocketSourceFolder.is.junk("junk")); // true
 * ```
 *
 * @category value-objects
 */
export const DocketSourceFolder = LiteralKit(["mailbox", "junk", "deleted"]).annotate({
  description: "Where in the mailbox a message was found.",
  ...StoredMailboxIdentity.DocketSourceFolder
})

/**
 * **Example** (Type a source folder)
 *
 * ```ts
 * import type { DocketSourceFolder } from "@beep/intake-domain";
 *
 * const folder: DocketSourceFolder = "deleted";
 * console.log(folder); // "deleted"
 * ```
 *
 * @category value-objects
 */
export type DocketSourceFolder = typeof DocketSourceFolder.Type

const docketMessageSourceFolderDefault: DocketSourceFolder = "mailbox"

/**
 * **Example** (Make a message)
 *
 * ```ts
 * import { DocketMessage } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const message = DocketMessage.make({
 *   bodyText: "Fixture body.",
 *   messageId: "message-1",
 *   receivedAt: "2030-01-02T10:00:00Z",
 *   receivedDate: LocalDate.make({ year: 2030, month: 1, day: 2 })
 * });
 * console.log(message.messageId); // "message-1"
 * ```
 *
 * @category value-objects
 */
export class DocketMessage extends S.Opaque<DocketMessage, { readonly brand: unique symbol }>()(
  S.Struct({
    attachments: S.Array(DocketAttachmentRef).pipe(
      S.withConstructorDefault(Effect.succeed([])),
      S.annotateKey({ description: "Attachment references, without bytes." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([]))
    ),
    bodyText: S.String.annotateKey({ description: "Plain-text body (never logged)." }),
    conversationId: optionalMessageId.annotateKey({
      description: "Provider thread id; dated entries share one identity per thread and date."
    }),
    internetMessageId: optionalMessageId.annotateKey({ description: "RFC 5322 message id; stable across folders." }),
    messageId: S.NonEmptyString.annotateKey({ description: "Provider id of the message." }),
    receivedAt: S.NonEmptyString.annotateKey({ description: "UTC receipt timestamp in ISO-8601 form." }),
    receivedDate: LocalDateFromString.annotateKey({
      description: "Calendar day of receipt in the practice time zone."
    }),
    sender: optionalText.annotateKey({ description: "Sender address (never logged)." }),
    sourceFolder: DocketSourceFolder.pipe(
      S.withConstructorDefault(Effect.succeed(docketMessageSourceFolderDefault)),
      S.annotateKey({ description: "Where in the mailbox the message was found; `mailbox` unless stated." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(docketMessageSourceFolderDefault))
    ),
    subject: optionalText.annotateKey({ description: "Subject line (never logged)." }),
    webLink: optionalText.annotateKey({ description: "Link that opens the message in Outlook." })
  }).annotate({
    description: "A mailbox message as the docket intake pipeline sees it.",
    ...StoredMailboxIdentity.DocketMessage
  })
) {}

/**
 * Bytes of a source document attached to a message, handed to the reviewer.
 *
 * **Example** (Make a source document)
 *
 * ```ts
 * import { DocketSourceDocument } from "@beep/intake-domain";
 *
 * const document = DocketSourceDocument.make({ bytes: new Uint8Array([1]), contentType: "application/pdf" });
 * console.log(document.bytes.byteLength); // 1
 * ```
 *
 * @category value-objects
 */
export class DocketSourceDocument extends S.Opaque<DocketSourceDocument, { readonly brand: unique symbol }>()(
  S.Struct({
    bytes: S.Uint8Array.annotateKey({ description: "Document bytes (never logged)." }),
    contentType: S.String.annotateKey({ description: "MIME type of the document." }),
    name: optionalText.annotateKey({ description: "File name (never logged)." }),
    text: optionalText.annotateKey({
      description: "Text of the document, when the adapter can supply it (never logged)."
    })
  }).annotate({
    description: "A source document attached to a message.",
    ...StoredMailboxIdentity.DocketSourceDocument
  })
) {}
