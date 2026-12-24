/**
 * Scripted stand-ins for the services the outbox handlers use: a recording
 * `M365` stub that stores attachment bytes the way Graph does, an in-memory
 * audit log, a synthetic attachment source and the real basis reader over
 * the stub.
 */
import {
  GraphAttachment,
  GraphEmailAddress,
  GraphEvent,
  GraphMailFolder,
  GraphMessage,
  GraphRecipient,
  M365,
  M365AttachmentCollection,
  M365AttachmentContent,
  M365Error,
  M365MessageCollection,
} from "@beep/m365";
import {
  OutboxAttachment,
  OutboxAttachmentSource,
  OutboxAuditError,
  OutboxAuditLog,
  OutboxBasisReader,
  OutboxDraftCreatedRecord,
  OutboxEventCreatedRecord,
  OutboxHandlerSettings,
  openOutboxDrafts,
} from "@beep/m365-mcp";
import { Sha256Hex } from "@beep/schema";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Hex from "effect/encoding/Hex";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { OutboxAttachmentDigest, OutboxAuditRecord } from "@beep/m365-mcp";

export const MAILBOX = "mailbox@example.test";
export const DRAFT_ID = "draft-1";
export const EVENT_ID = "event-1";
/** The id the stub gives the mailbox's Deleted Items folder. */
export const DELETED_ITEMS_FOLDER_ID = "deleteditems-folder";
export const SETTINGS = OutboxHandlerSettings.make({
  mailbox: MAILBOX,
  maxAttachments: 4,
  maxMessageAttachmentBytes: 1024,
});

const GRAPH_SIZE_OVERHEAD = 200;

const FILE_ATTACHMENT = "#microsoft.graph.fileAttachment";

export const digestOf = (seed: number): Sha256Hex => Sha256Hex.make(Str.repeat(64)(`${seed % 10}`));

export const sha256Of = (content: Uint8Array): Effect.Effect<Sha256Hex, never, Digest.Digest> =>
  Effect.gen(function* () {
    const crypto = yield* Digest.Digest;
    const digest1 = yield* crypto.digest(Digest.sha256, content);
    return Sha256Hex.make(Hex.encode(digest1));
  });

export const recipients = (addresses: ReadonlyArray<string>): ReadonlyArray<GraphRecipient> =>
  A.map(addresses, (address) =>
    GraphRecipient.make({ emailAddress: GraphEmailAddress.makeOption({ address: O.some(address) }) })
  );

export const storedDraft = GraphMessage.make({
  bccRecipients: O.some([]),
  ccRecipients: O.some(recipients(["copy@example.test"])),
  id: DRAFT_ID,
  internetMessageId: O.some("<fixture@example.test>"),
  isDraft: O.some(true),
  subject: O.some("Fixture subject"),
  toRecipients: O.some(recipients(["first@example.test"])),
  webLink: O.some("https://outlook.example.test/owa/?ItemID=draft-1"),
});

type StoredFile = {
  readonly content: Uint8Array;
  readonly id: string;
  readonly isInline: boolean;
  readonly name: string;
  readonly odataType: string;
  readonly reportsSize: boolean;
};

export const storedFile = (file: {
  readonly content: Uint8Array;
  readonly id?: string;
  readonly name: string;
}): StoredFile => ({
  content: file.content,
  id: file.id ?? `stored-${file.name}`,
  isInline: false,
  name: file.name,
  odataType: FILE_ATTACHMENT,
  reportsSize: true,
});

export const FIXTURE_CONTENT = new Uint8Array(16).fill(7);
export const fixtureFile = storedFile({ content: FIXTURE_CONTENT, name: "fixture.pdf" });

type WorldState = {
  readonly appendFailsFor: ReadonlyArray<OutboxAuditRecord["_tag"]>;
  readonly appendFailsOnce: ReadonlyArray<OutboxAuditRecord["_tag"]>;
  readonly createdInternetMessageId: O.Option<string>;
  readonly calls: ReadonlyArray<string>;
  readonly corruptUploads: boolean;
  readonly draft: GraphMessage;
  readonly event: GraphEvent;
  readonly eventFailure: O.Option<M365Error>;
  readonly failDownloads: boolean;
  readonly failAttachmentAt: O.Option<number>;
  readonly files: ReadonlyArray<StoredFile>;
  readonly knownDraftIds: ReadonlyArray<string>;
  readonly listFailure: O.Option<M365Error>;
  readonly failingMessageIds: ReadonlyArray<string>;
  readonly missingMessageIds: ReadonlyArray<string>;
  readonly categoryFailure: O.Option<M365Error>;
  readonly mailFolderFailure: O.Option<M365Error>;
  readonly messages: ReadonlyArray<GraphMessage>;
  readonly nextId: number;
  readonly pagedConversation: boolean;
  readonly pagedListing: boolean;
  readonly responseFiles: ReadonlyArray<StoredFile>;
  readonly records: ReadonlyArray<OutboxAuditRecord>;
  readonly sendFailure: O.Option<M365Error>;
  readonly updateFailure: O.Option<M365Error>;
  readonly userIds: ReadonlyArray<O.Option<string>>;
};

const initialState: WorldState = {
  appendFailsFor: [],
  appendFailsOnce: [],
  createdInternetMessageId: storedDraft.internetMessageId,
  calls: [],
  corruptUploads: false,
  draft: storedDraft,
  event: GraphEvent.make({ id: EVENT_ID }),
  eventFailure: O.none(),
  failDownloads: false,
  failAttachmentAt: O.none(),
  files: [fixtureFile],
  knownDraftIds: [DRAFT_ID],
  listFailure: O.none(),
  failingMessageIds: [],
  missingMessageIds: [],
  categoryFailure: O.none(),
  mailFolderFailure: O.none(),
  messages: [],
  nextId: 1,
  pagedConversation: false,
  pagedListing: false,
  responseFiles: [],
  records: [],
  sendFailure: O.none(),
  updateFailure: O.none(),
  userIds: [],
};

type OutboxWorldShape = {
  readonly calls: Effect.Effect<ReadonlyArray<string>>;
  readonly records: Effect.Effect<ReadonlyArray<OutboxAuditRecord>>;
  readonly reset: Effect.Effect<void>;
  readonly script: (patch: Partial<WorldState>) => Effect.Effect<void>;
  readonly state: Ref.Ref<WorldState>;
  readonly userIds: Effect.Effect<ReadonlyArray<O.Option<string>>>;
};

export class OutboxWorld extends Context.Service<OutboxWorld, OutboxWorldShape>()(
  "@beep/m365-mcp/test/OutboxWorld.fixture/OutboxWorld"
) {}

const OutboxWorldLayer = Layer.effect(
  OutboxWorld,
  Effect.gen(function* () {
    const state = yield* Ref.make(initialState);
    return OutboxWorld.of({
      calls: Ref.get(state).pipe(Effect.map((current) => current.calls)),
      records: Ref.get(state).pipe(Effect.map((current) => current.records)),
      reset: Ref.set(state, initialState),
      script: Effect.fn("OutboxWorld.script")(function* (patch) {
        yield* Ref.update(state, (current) => ({ ...current, ...patch }));
      }),
      state,
      userIds: Ref.get(state).pipe(Effect.map((current) => current.userIds)),
    });
  })
);

const notScripted = Effect.fn("OutboxWorld.notScripted")(() =>
  Effect.die(new Error("the outbox handlers must not call this verb"))
);

const corrupted = (content: Uint8Array): Uint8Array => content.map((byte, index) => (index === 0 ? byte ^ 0xff : byte));

const StubM365Layer = Layer.effect(
  M365,
  Effect.gen(function* () {
    const { state } = yield* OutboxWorld;
    const called = (name: string, request: { readonly userId: O.Option<string> }) =>
      Ref.update(state, (current) => ({
        ...current,
        calls: A.append(current.calls, name),
        userIds: A.append(current.userIds, request.userId),
      }));
    const countOf = (name: string) =>
      Ref.get(state).pipe(Effect.map((current) => A.length(A.filter(current.calls, (call) => call === name))));

    return M365.of({
      addMessageAttachment: Effect.fn("StubM365.addMessageAttachment")(function* (request) {
        const index = yield* countOf("addMessageAttachment");
        yield* called("addMessageAttachment", request);
        const current = yield* Ref.get(state);
        if (O.contains(current.failAttachmentAt, index)) {
          return yield* M365Error.fromReason("response status", { resource: "attachments", status: 413 });
        }
        const file = storedFile({
          content: current.corruptUploads ? corrupted(request.content) : request.content,
          id: `uploaded-${index + 1}`,
          name: request.name,
        });
        yield* Ref.update(state, (latest) => ({ ...latest, files: A.append(latest.files, file) }));
        return GraphAttachment.make({
          id: file.id,
          name: O.some(file.name),
          size: O.some(file.content.byteLength + GRAPH_SIZE_OVERHEAD),
        });
      }),
      createDraftMessage: Effect.fn("StubM365.createDraftMessage")(function* (request) {
        yield* called("createDraftMessage", request);
        yield* Ref.update(state, (current) => ({ ...current, files: [] }));
        const current = yield* Ref.get(state);
        return GraphMessage.make({
          id: DRAFT_ID,
          internetMessageId: current.createdInternetMessageId,
          isDraft: O.some(true),
          webLink: storedDraft.webLink,
        });
      }),
      createEvent: Effect.fn("StubM365.createEvent")(function* (request) {
        yield* called("createEvent", request);
        return GraphEvent.make({ id: EVENT_ID, subject: O.some(request.event.subject) });
      }),
      createMasterCategory: notScripted,
      createResponseDraft: Effect.fn("StubM365.createResponseDraft")(function* (request) {
        yield* called("createResponseDraft", request);
        const current = yield* Ref.get(state);
        yield* Ref.update(state, (latest) => ({ ...latest, files: latest.responseFiles }));
        const forwards = request.kind === "forward";
        return GraphMessage.make({
          bccRecipients: O.some([]),
          ccRecipients: O.some(request.kind === "reply-all" ? recipients(["copy@example.test"]) : []),
          id: DRAFT_ID,
          internetMessageId: current.createdInternetMessageId,
          isDraft: O.some(true),
          subject: O.some(forwards ? "FW: Fixture subject" : "RE: Fixture subject"),
          toRecipients: O.some(recipients(forwards ? request.toRecipients : ["counsel@example.test"])),
          webLink: storedDraft.webLink,
        });
      }),
      deleteDraftMessage: Effect.fn("StubM365.deleteDraftMessage")(function* (request) {
        yield* called("deleteDraftMessage", request);
      }),
      deleteEvent: notScripted,
      deltaDriveItems: notScripted,
      downloadDriveItemContent: notScripted,
      downloadMessageAttachment: Effect.fn("StubM365.downloadMessageAttachment")(function* (request) {
        yield* called("downloadMessageAttachment", request);
        const current = yield* Ref.get(state);
        return yield* pipe(
          A.findFirst(current.files, (file) => !current.failDownloads && file.id === request.attachmentId),
          O.match({
            onNone: () =>
              Effect.fail(M365Error.fromReason("response status", { resource: "attachments", status: 404 })),
            onSome: (file) => Effect.succeed(M365AttachmentContent.make({ bytes: file.content })),
          })
        );
      }),
      ensureMasterCategories: notScripted,
      findEventsByIdempotencyKey: notScripted,
      getEvent: Effect.fn("StubM365.getEvent")(function* (request) {
        yield* called("getEvent", request);
        const current = yield* Ref.get(state);
        return yield* pipe(
          current.eventFailure,
          O.match({ onNone: () => Effect.succeed(current.event), onSome: Effect.fail })
        );
      }),
      getListItem: notScripted,
      getMailFolder: Effect.fn("StubM365.getMailFolder")(function* (request) {
        yield* called("getMailFolder", request);
        const current = yield* Ref.get(state);
        yield* pipe(current.mailFolderFailure, O.match({ onNone: () => Effect.void, onSome: Effect.fail }));
        return GraphMailFolder.make({ id: `${request.folder}-folder` });
      }),
      getMessage: Effect.fn("StubM365.getMessage")(function* (request) {
        yield* called("getMessage", request);
        const current = yield* Ref.get(state);
        if (A.contains(current.missingMessageIds, request.messageId)) {
          return yield* M365Error.fromReason("response status", { resource: "messages", status: 404 });
        }
        if (A.contains(current.failingMessageIds, request.messageId)) {
          return yield* M365Error.fromReason("transport", { resource: "messages" });
        }
        return pipe(
          A.findFirst(current.messages, (message) => message.id === request.messageId),
          O.getOrElse(() => current.draft)
        );
      }),
      getMessageAuthoredText: notScripted,
      getSite: notScripted,
      listDriveItemVersions: notScripted,
      listDrives: notScripted,
      listEvents: notScripted,
      listMasterCategories: notScripted,
      listMessageAttachments: Effect.fn("StubM365.listMessageAttachments")(function* (request) {
        yield* called("listMessageAttachments", request);
        const current = yield* Ref.get(state);
        return M365AttachmentCollection.make({
          "@odata.nextLink": current.pagedListing ? O.some("https://graph.example.test/v1.0/next-page") : O.none(),
          value: A.map(current.files, (file) =>
            GraphAttachment.make({
              "@odata.type": O.some(file.odataType),
              id: file.id,
              isInline: O.some(file.isInline),
              name: O.liftPredicate(file.name, Str.isNonEmpty),
              size: file.reportsSize ? O.some(file.content.byteLength + GRAPH_SIZE_OVERHEAD) : O.none(),
            })
          ),
        });
      }),
      listMessages: Effect.fn("StubM365.listMessages")(function* (request) {
        yield* called("listMessages", request);
        const current = yield* Ref.get(state);
        yield* pipe(current.listFailure, O.match({ onNone: () => Effect.void, onSome: Effect.fail }));
        return M365MessageCollection.make({
          "@odata.nextLink": current.pagedConversation ? O.some("https://graph.example.test/v1.0/next-page") : O.none(),
          value: A.filter(current.messages, (message) => {
            const matches = (property: string) => (id: string) =>
              O.contains(request.filter, `${property} eq '${Str.replaceAll("'", "''")(id)}'`);
            return (
              O.exists(message.conversationId, matches("conversationId")) ||
              O.exists(message.internetMessageId, matches("internetMessageId"))
            );
          }),
        });
      }),
      listSites: notScripted,
      sendDraftMessage: Effect.fn("StubM365.sendDraftMessage")(function* (request) {
        yield* called("sendDraftMessage", request);
        const current = yield* Ref.get(state);
        return yield* pipe(
          current.sendFailure,
          O.match({ onNone: () => Effect.void, onSome: (error) => Effect.fail(error) })
        );
      }),
      updateDraftMessage: Effect.fn("StubM365.updateDraftMessage")(function* (request) {
        yield* called("updateDraftMessage", request);
        const current = yield* Ref.get(state);
        yield* pipe(current.updateFailure, O.match({ onNone: () => Effect.void, onSome: Effect.fail }));
        if (!Equal.equals(request.changeKey, current.draft.changeKey)) {
          return yield* M365Error.fromReason("response status", { resource: "messages", status: 412 });
        }
        const { patch } = request;
        const updated = GraphMessage.make({
          ...current.draft,
          bccRecipients: O.orElse(O.map(patch.bccRecipients, recipients), () => current.draft.bccRecipients),
          ccRecipients: O.orElse(O.map(patch.ccRecipients, recipients), () => current.draft.ccRecipients),
          subject: O.orElse(patch.subject, () => current.draft.subject),
          toRecipients: O.orElse(O.map(patch.toRecipients, recipients), () => current.draft.toRecipients),
        });
        yield* Ref.update(state, (latest) => ({ ...latest, draft: updated }));
        return updated;
      }),
      updateEvent: Effect.fn("StubM365.updateEvent")(function* (request) {
        yield* called("updateEvent", request);
        return GraphEvent.make({ id: request.eventId });
      }),
      updateMessageCategories: Effect.fn("StubM365.updateMessageCategories")(function* (request) {
        yield* called("updateMessageCategories", request);
        const current = yield* Ref.get(state);
        const stored = A.findFirst(current.messages, (message) => message.id === request.messageId);
        const matches = O.exists(stored, (message) =>
          O.exists(request.changeKey, (changeKey) => O.contains(message.changeKey, changeKey))
        );
        yield* pipe(current.categoryFailure, O.match({ onNone: () => Effect.void, onSome: Effect.fail }));
        if (!matches) {
          return yield* M365Error.fromReason("response status", { resource: "messages", status: 412 });
        }
        const updated = (message: GraphMessage) =>
          GraphMessage.make({
            ...message,
            categories: O.some(request.categories),
            changeKey: O.map(message.changeKey, (changeKey) => `${changeKey}+`),
          });
        yield* Ref.update(state, (latest) => ({
          ...latest,
          messages: A.map(latest.messages, (message) =>
            message.id === request.messageId ? updated(message) : message
          ),
        }));
        return yield* Effect.fromOption(stored, () => M365Error.fromReason("transport")).pipe(Effect.map(updated));
      }),
    });
  })
);

const isDraftCreated = S.is(OutboxDraftCreatedRecord);
const isEventCreated = S.is(OutboxEventCreatedRecord);

const StubAuditLogLayer = Layer.effect(
  OutboxAuditLog,
  Effect.gen(function* () {
    const { state } = yield* OutboxWorld;
    return OutboxAuditLog.of({
      append: Effect.fn("StubAuditLog.append")(function* (record) {
        const current = yield* Ref.get(state);
        if (A.contains(current.appendFailsOnce, record._tag)) {
          yield* Ref.update(state, (latest) => ({
            ...latest,
            appendFailsOnce: A.filter(latest.appendFailsOnce, (tag) => tag !== record._tag),
          }));
          return yield* OutboxAuditError.make({ message: "The audit record could not be appended.", reason: "append" });
        }
        if (A.contains(current.appendFailsFor, record._tag)) {
          return yield* OutboxAuditError.make({ message: "The audit record could not be appended.", reason: "append" });
        }
        yield* Ref.update(state, (latest) => ({ ...latest, records: A.append(latest.records, record) }));
      }),
      createdDraft: Effect.fn("StubAuditLog.createdDraft")(function* (draftId) {
        const current = yield* Ref.get(state);
        return A.findLast(current.records, (record) => isDraftCreated(record) && record.draftId === draftId).pipe(
          O.filter(isDraftCreated)
        );
      }),
      hasCreatedDraft: Effect.fn("StubAuditLog.hasCreatedDraft")(function* (draftId) {
        const current = yield* Ref.get(state);
        return (
          A.contains(current.knownDraftIds, draftId) ||
          A.some(current.records, (record) => isDraftCreated(record) && record.draftId === draftId)
        );
      }),
      hasCreatedEvent: Effect.fn("StubAuditLog.hasCreatedEvent")(function* (eventId) {
        const current = yield* Ref.get(state);
        return A.some(current.records, (record) => isEventCreated(record) && record.eventId === eventId);
      }),
      openDrafts: Ref.get(state).pipe(Effect.map((current) => openOutboxDrafts(current.records))),
      nextAuditId: Ref.modify(state, (current) => [
        `audit-${current.nextId}`,
        { ...current, nextId: current.nextId + 1 },
      ]),
    });
  })
);

/** The bytes the synthetic attachment source yields for the path at `index`. */
export const sourceContent = (index: number): Uint8Array => new Uint8Array(16).fill(index + 1);

const StubAttachmentSourceLayer = Layer.effect(
  OutboxAttachmentSource,
  Effect.gen(function* () {
    const crypto = yield* Digest.Digest;
    return OutboxAttachmentSource.of({
      resolve: Effect.fn("StubAttachmentSource.resolve")(function* (paths) {
        return yield* Effect.forEach(
          paths,
          (path, index) =>
            sha256Of(sourceContent(index)).pipe(
              Effect.provideService(Digest.Digest, crypto),
              Effect.map((sha256) =>
                OutboxAttachment.make({
                  content: sourceContent(index),
                  contentType: "application/pdf",
                  name: pipe(
                    A.last(Str.split("/")(path)),
                    O.getOrElse(() => path)
                  ),
                  sha256,
                  size: 16,
                })
              )
            ),
          { concurrency: 1 }
        );
      }),
    });
  })
);

/**
 * The scripted world: provides `OutboxWorld`, `Crypto` and the four services
 * the outbox handlers depend on.
 */
export const OutboxWorldServices = Layer.mergeAll(
  OutboxBasisReader.layer(MAILBOX).pipe(Layer.provideMerge(StubM365Layer)),
  StubAuditLogLayer,
  StubAttachmentSourceLayer
).pipe(Layer.provideMerge(Layer.mergeAll(OutboxWorldLayer, NodeCrypto.layer)));

const FIXED_AT = DateTime.makeUnsafe("2030-01-15T12:00:00Z");

/** The record `create_event` would have written for the stored event. */
export const eventCreatedRecord = OutboxEventCreatedRecord.make({
  at: FIXED_AT,
  auditId: "audit-0",
  eventId: EVENT_ID,
  subject: "Fixture event",
});

/** The record `create_draft` would have written for the stored draft. */
export const draftCreatedRecord = (attachments: ReadonlyArray<OutboxAttachmentDigest>): OutboxDraftCreatedRecord =>
  OutboxDraftCreatedRecord.make({
    at: FIXED_AT,
    attachments,
    auditId: "audit-0",
    bcc: [],
    cc: ["copy@example.test"],
    draftId: DRAFT_ID,
    subject: "Fixture subject",
    to: ["first@example.test"],
  });
