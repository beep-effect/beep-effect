import {
  GraphDateTimeTimeZone,
  GraphEmailAddress,
  GraphEvent,
  GraphEventAttendee,
  GraphItemBody,
  GraphMessage,
  GraphRecipient,
  M365Error,
} from "@beep/m365";
import {
  makeOutboxToolkitHandlers,
  OutboxDraftCreated,
  OutboxDraftCreatedRecord,
  OutboxDraftView,
  OutboxSendResult,
  OutboxToolError,
  OutboxToolkit,
} from "@beep/m365-mcp";
import { it } from "@beep/test-runner";
import { assert, describe } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  DRAFT_ID,
  digestOf,
  draftCreatedRecord,
  EVENT_ID,
  eventCreatedRecord,
  FIXTURE_CONTENT,
  fixtureFile,
  MAILBOX,
  OutboxWorld,
  OutboxWorldServices,
  SETTINGS,
  sha256Of,
  sourceContent,
  storedDraft,
  storedFile,
} from "./OutboxWorld.fixture.ts";
import type { OutboxAuditRecord, OutboxBasisPinRef } from "@beep/m365-mcp";

const HandlersLayer = makeOutboxToolkitHandlers(SETTINGS).pipe(Layer.provideMerge(OutboxWorldServices));

const head = <A, E, R>(stream: Stream.Stream<A, E, R>): Effect.Effect<A, E, R> =>
  Stream.runHead(stream).pipe(
    Effect.flatMap(
      O.match({
        onNone: () => Effect.die(new Error("the tool returned no result")),
        onSome: Effect.succeed,
      })
    )
  );

const jsonText = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const isSendResult = S.is(OutboxSendResult);
const isToolError = S.is(OutboxToolError);
const isDraftCreated = S.is(OutboxDraftCreated);
const isDraftView = S.is(OutboxDraftView);

const sendParams = Effect.gen(function* () {
  return {
    draftId: DRAFT_ID,
    expect: {
      attachments: [{ name: "fixture.pdf", sha256: yield* sha256Of(FIXTURE_CONTENT), size: FIXTURE_CONTENT.length }],
      bcc: [],
      cc: ["COPY@example.test"],
      subject: " Fixture subject ",
      to: ["first@example.test"],
    },
  };
});

const createDraftParams = {
  attachmentPaths: ["/staging/one.pdf", "/staging/two.pdf"],
  body: "Synthetic body for a fixture.",
  bodyType: "text",
  subject: "Fixture subject",
  to: ["first@example.test"],
} as const;

const eventParams = {
  end: { dateTime: "2030-01-16T00:00:00", timeZone: "UTC" },
  isAllDay: true,
  start: { dateTime: "2030-01-15T00:00:00", timeZone: "UTC" },
  subject: "Fixture event",
};

const eventAt = (dateTime: string) =>
  GraphDateTimeTimeZone.makeOption({ dateTime: O.some(dateTime), timeZone: O.some("UTC") });

const pinnedEvent = GraphEvent.make({
  changeKey: O.some("event-key-1"),
  end: eventAt("2030-01-15T10:00:00.0000000"),
  id: EVENT_ID,
  isReminderOn: O.some(true),
  reminderMinutesBeforeStart: O.some(15),
  start: eventAt("2030-01-15T09:00:00.0000000"),
  subject: O.some("Hearing"),
  type: O.some("singleInstance"),
});

const sender = (address: string) =>
  GraphRecipient.makeOption({ emailAddress: GraphEmailAddress.makeOption({ address: O.some(address) }) });

const conversationMessage = (fields: {
  readonly from: string;
  readonly id: string;
  readonly isDraft?: boolean;
  readonly received: string;
}) =>
  GraphMessage.make({
    changeKey: O.some(`${fields.id}-key`),
    conversationId: O.some("conversation-1"),
    from: sender(fields.from),
    id: fields.id,
    internetMessageId: O.some(`<${fields.id}@example.test>`),
    isDraft: O.some(fields.isDraft ?? false),
    receivedDateTime: O.some(fields.received),
  });

const requestMessage = conversationMessage({
  from: "counsel@example.test",
  id: "request",
  received: "2030-01-10T09:00:00Z",
});

type PinRefInput = typeof OutboxBasisPinRef.Encoded;

const eventBasis: ReadonlyArray<PinRefInput> = [
  {
    id: EVENT_ID,
    kind: "event",
    view: {
      end: { dateTime: "2030-01-15T10:00:00.0000000", timeZone: "UTC" },
      isAllDay: false,
      isCancelled: false,
      start: { dateTime: "2030-01-15T09:00:00.0000000", timeZone: "UTC" },
      subject: "Hearing",
    },
  },
];
const messageBasis: ReadonlyArray<PinRefInput> = [
  { id: "request", kind: "message", view: { internetMessageId: "<request@example.test>" } },
];

const createWithBasis = Effect.fn("createWithBasis")(function* (basis: ReadonlyArray<PinRefInput>) {
  const toolkit = yield* OutboxToolkit;
  const handle = yield* toolkit.handle("m365_outbox_create_draft", {
    basis,
    body: "Synthetic body for a fixture.",
    bodyType: "text",
    subject: "Fixture subject",
    to: ["first@example.test"],
  });
  return yield* head(handle);
});

const basisOfDraft = Effect.gen(function* () {
  const toolkit = yield* OutboxToolkit;
  const handle = yield* toolkit.handle("m365_outbox_get_draft", { draftId: DRAFT_ID });
  const output = yield* head(handle);
  assert.isFalse(output.isFailure);
  const report = isDraftView(output.result) ? O.some(output.result.basis) : O.none();
  return O.map(report, (found) => [
    found.verdict,
    A.map(found.pins, ({ status }) => (status._tag === "Changed" ? status.fields : status._tag)),
  ]);
});

const isDraftCreatedRecord = S.is(OutboxDraftCreatedRecord);

const tags = A.map((record: OutboxAuditRecord) => record._tag);
const auditIds = A.map((record: OutboxAuditRecord) => record.auditId);
const sends = (calls: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.filter(calls, (call) => call === "sendDraftMessage");

const seedRecordedDraft = Effect.gen(function* () {
  const world = yield* OutboxWorld;
  yield* world.script({ records: [draftCreatedRecord([])] });
  return world;
});

const send = Effect.gen(function* () {
  const toolkit = yield* OutboxToolkit;
  const sendParams27 = yield* sendParams;
  const handle1 = yield* toolkit.handle("m365_outbox_send_draft", sendParams27);
  return yield* head(handle1);
});

const refusedWith = Effect.gen(function* () {
  const output = yield* send;
  assert.isFalse(output.isFailure);
  return isSendResult(output.result) ? [output.result.outcome, output.result.mismatches] : [];
});

describe("@beep/m365-mcp outbox handlers", () => {
  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft", (it) => {
    it.effect(
      "attaches each file, reads the stored bytes back and returns the local digests",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;

        const handle2 = yield* toolkit.handle("m365_outbox_create_draft", createDraftParams);
        const output = yield* head(handle2);
        const records = yield* world.records;

        assert.isFalse(output.isFailure);
        assert.isTrue(isDraftCreated(output.result));
        if (isDraftCreated(output.result)) {
          assert.strictEqual(output.result.draftId, DRAFT_ID);
          assert.deepStrictEqual(
            A.map(output.result.attachments, (attachment) => [attachment.name, attachment.size, attachment.sha256]),
            [
              ["one.pdf", 16, yield* sha256Of(sourceContent(0))],
              ["two.pdf", 16, yield* sha256Of(sourceContent(1))],
            ]
          );
        }
        const calls3 = yield* world.calls;
        assert.deepStrictEqual(calls3, [
          "createDraftMessage",
          "addMessageAttachment",
          "addMessageAttachment",
          "listMessageAttachments",
          "downloadMessageAttachment",
          "downloadMessageAttachment",
        ]);
        assert.deepStrictEqual(tags(records), ["draft-created"]);
        const userIds4 = yield* world.userIds;
        assert.deepStrictEqual(userIds4, A.replicate(O.some(MAILBOX), 6));
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft failing on the second attachment", (it) => {
    it.effect(
      "deletes the draft it created and records nothing",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        yield* world.script({ failAttachmentAt: O.some(1) });

        const handle5 = yield* toolkit.handle("m365_outbox_create_draft", createDraftParams);
        const output = yield* head(handle5);

        assert.isTrue(output.isFailure);
        const calls6 = yield* world.calls;
        assert.deepStrictEqual(calls6, [
          "createDraftMessage",
          "addMessageAttachment",
          "addMessageAttachment",
          "deleteDraftMessage",
        ]);
        const records7 = yield* world.records;
        assert.deepStrictEqual(records7, []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft whose upload does not round-trip", (it) => {
    it.effect(
      "deletes the draft when the stored bytes differ from the local files",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        yield* world.script({ corruptUploads: true });

        const handle8 = yield* toolkit.handle("m365_outbox_create_draft", createDraftParams);
        const output = yield* head(handle8);

        assert.isTrue(output.isFailure);
        if (isToolError(output.result)) {
          assertSome(output.result.reason, "round-trip-mismatch");
        }
        const calls9 = yield* world.calls;
        assertSome(A.last(calls9), "deleteDraftMessage");
        const records10 = yield* world.records;
        assert.deepStrictEqual(records10, []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft whose audit record cannot be written", (it) => {
    it.effect(
      "deletes the draft",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        yield* world.script({ appendFailsFor: ["draft-created"] });

        const handle11 = yield* toolkit.handle("m365_outbox_create_draft", createDraftParams);
        const output = yield* head(handle11);

        assert.isTrue(output.isFailure);
        const calls12 = yield* world.calls;
        assertSome(A.last(calls12), "deleteDraftMessage");
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("get_draft of a sparse or missing draft", (it) => {
    it.effect(
      "reports the body by length only, a missing subject as empty text and an unnamed attachment as unverified",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        const body = "Synthetic body for a fixture.";
        yield* world.script({
          draft: GraphMessage.make({
            ...storedDraft,
            body: GraphItemBody.makeOption({ content: O.some(body), contentType: O.some("text") }),
            subject: O.none(),
          }),
          files: [storedFile({ content: FIXTURE_CONTENT, id: "stored-unnamed", name: "" })],
        });

        const output = yield* toolkit.handle("m365_outbox_get_draft", { draftId: DRAFT_ID }).pipe(Effect.flatMap(head));

        assert.isTrue(isDraftView(output.result));
        if (isDraftView(output.result)) {
          assert.strictEqual(output.result.bodyLength, body.length);
          assert.strictEqual(output.result.subject, "");
          assert.deepStrictEqual([output.result.attachments, output.result.unverifiedAttachmentCount], [[], 1]);
        }
        const text = yield* jsonText(output.encodedResult);
        assert.notInclude(text, body);
      })
    );

    it.effect(
      "says a draft that is no longer in the mailbox was sent or deleted",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        yield* world.script({ missingMessageIds: [DRAFT_ID] });

        const output = yield* toolkit.handle("m365_outbox_get_draft", { draftId: DRAFT_ID }).pipe(Effect.flatMap(head));

        assert.isTrue(output.isFailure);
        assert.isTrue(isToolError(output.result));
        if (isToolError(output.result)) {
          assert.include(output.result.message, "no such item in the mailbox");
        }
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("get_draft", (it) => {
    it.effect(
      "returns recipients, subject and the stored attachments by content length and digest, and no body, and counts a file it cannot hash",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        const getDraft = toolkit.handle("m365_outbox_get_draft", { draftId: DRAFT_ID }).pipe(Effect.flatMap(head));

        const output = yield* getDraft;
        yield* world.script({
          files: [
            fixtureFile,
            {
              ...storedFile({ content: FIXTURE_CONTENT, name: "item.msg" }),
              odataType: "#microsoft.graph.itemAttachment",
            },
          ],
        });
        const unverified = yield* getDraft;

        assert.isTrue(isDraftView(output.result));
        if (isDraftView(output.result)) {
          assert.isTrue(output.result.isDraft);
          assert.deepStrictEqual(output.result.to, ["first@example.test"]);
          assert.deepStrictEqual(output.result.cc, ["copy@example.test"]);
          assert.strictEqual(output.result.subject, "Fixture subject");
          assert.strictEqual(output.result.unverifiedAttachmentCount, 0);
          assert.deepStrictEqual(
            A.map(output.result.attachments, (attachment) => [attachment.name, attachment.size, attachment.sha256]),
            [["fixture.pdf", 16, yield* sha256Of(FIXTURE_CONTENT)]]
          );
        }
        assert.notProperty(output.encodedResult, "body");
        assert.isFalse(unverified.isFailure);
        assert.isTrue(isDraftView(unverified.result));
        if (isDraftView(unverified.result)) {
          assert.strictEqual(unverified.result.unverifiedAttachmentCount, 1);
          assert.deepStrictEqual(
            A.map(unverified.result.attachments, (attachment) => attachment.name),
            ["fixture.pdf"]
          );
        }
        const unverifiedText = yield* jsonText(unverified.encodedResult);
        assert.notInclude(unverifiedText, "item.msg");
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("send_draft with a matching expectation", (it) => {
    it.effect(
      "hashes the stored bytes and refuses an unversioned send without calling Graph",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;

        const output = yield* send;
        const records = yield* world.records;
        const calls = yield* world.calls;

        assert.isFalse(output.isFailure);
        assert.isTrue(isSendResult(output.result));
        if (isSendResult(output.result)) {
          assert.strictEqual(output.result.outcome, "refused");
          assert.deepStrictEqual(output.result.mismatches, ["version-unbound"]);
          assert.isTrue(output.result.auditRecorded);
          assert.deepStrictEqual(auditIds(records), [output.result.auditId]);
        }
        assert.deepStrictEqual(tags(records), ["send-outcome"]);
        assert.deepStrictEqual(calls, ["getMessage", "listMessageAttachments", "downloadMessageAttachment"]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("send_draft against a draft edited elsewhere", (it) => {
    it.effect(
      "refuses a changed subject, a swapped attachment, an added attachment and an unverifiable attachment",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const swapped = storedFile({ content: new Uint8Array(16).fill(8), name: "fixture.pdf" });
        const added = storedFile({ content: new Uint8Array(4).fill(1), name: "added.pdf" });

        yield* world.script({ draft: { ...storedDraft, subject: O.some("Edited in Outlook") } });
        const subject = yield* refusedWith;
        yield* world.script({ draft: storedDraft, files: [swapped] });
        const digest = yield* refusedWith;
        yield* world.script({ files: [fixtureFile, added] });
        const extra = yield* refusedWith;
        yield* world.script({ files: [] });
        const removed = yield* refusedWith;
        yield* world.script({ files: [{ ...fixtureFile, odataType: "#microsoft.graph.referenceAttachment" }] });
        const reference = yield* refusedWith;
        yield* world.script({ files: [{ ...fixtureFile, isInline: true }] });
        const inline = yield* refusedWith;
        yield* world.script({ files: A.replicate(fixtureFile, 5) });
        const tooMany = yield* refusedWith;
        yield* world.script({ files: [storedFile({ content: new Uint8Array(2048), name: "huge.bin" })] });
        const tooLarge = yield* refusedWith;
        yield* world.script({ files: [{ ...fixtureFile, id: "not/a-path-segment" }] });
        const unsafeId = yield* refusedWith;
        yield* world.script({ files: [{ ...fixtureFile, reportsSize: false }] });
        const unsized = yield* refusedWith;
        yield* world.script({ files: [fixtureFile], pagedListing: true });
        const paged = yield* refusedWith;
        yield* world.script({ failDownloads: true, files: [fixtureFile], pagedListing: false });
        const undownloadable = yield* refusedWith;
        const records = yield* world.records;
        const calls = yield* world.calls;

        assert.deepStrictEqual(subject, ["refused", ["subject"]]);
        assert.deepStrictEqual(
          digest,
          ["refused", ["attachment-digest"]],
          "same name and reported size, different bytes"
        );
        assert.deepStrictEqual(extra, ["refused", ["attachments"]]);
        assert.deepStrictEqual(removed, ["refused", ["attachments"]]);
        assert.deepStrictEqual(reference, ["refused", ["attachments"]]);
        assert.deepStrictEqual(inline, ["refused", ["attachments"]]);
        assert.deepStrictEqual(tooMany, ["refused", ["attachments"]]);
        assert.deepStrictEqual(tooLarge, ["refused", ["attachments"]]);
        assert.deepStrictEqual(unsafeId, ["refused", ["attachments"]]);
        assert.deepStrictEqual(unsized, ["refused", ["attachments"]]);
        assert.deepStrictEqual(paged, ["refused", ["attachments"]]);
        assert.deepStrictEqual(undownloadable, ["refused", ["attachments"]]);
        assert.deepStrictEqual(tags(records), A.replicate("send-outcome", 12));
        assert.deepStrictEqual(sends(calls), []);
        assert.lengthOf(
          A.filter(calls, (call) => call === "downloadMessageAttachment"),
          5,
          "subject, swap, extra (2 files) and the failing download; nothing downloads past a limit or an unverifiable attachment"
        );
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("send_draft for a draft this server did not create", (it) => {
    it.effect(
      "refuses with not-created-here alone, reads and downloads nothing, and records one refused outcome",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ knownDraftIds: [] });

        const output = yield* send;
        const records = yield* world.records;

        assert.isFalse(output.isFailure);
        assert.isTrue(isSendResult(output.result));
        if (isSendResult(output.result)) {
          assert.strictEqual(output.result.outcome, "refused");
          assert.deepStrictEqual(
            output.result.mismatches,
            ["not-created-here"],
            "the stored draft matches in every field; only the creation record is missing"
          );
          assert.isTrue(output.result.auditRecorded);
        }
        const calls13 = yield* world.calls;
        assert.deepStrictEqual(calls13, []);
        assert.deepStrictEqual(
          A.map(records, (record) =>
            record._tag === "send-outcome" ? [record._tag, record.outcome, record.mismatches] : [record._tag]
          ),
          [["send-outcome", "refused", ["not-created-here"]]]
        );

        yield* world.script({ records: [draftCreatedRecord([])] });
        const own = yield* send;

        assert.isTrue(isSendResult(own.result) && own.result.outcome === "refused");
        if (isSendResult(own.result)) {
          assert.deepStrictEqual(
            own.result.mismatches,
            ["version-unbound"],
            "a creation record permits checking but cannot authorize an unbound send"
          );
        }
        const calls14 = yield* world.calls;
        assert.deepStrictEqual(sends(calls14), []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("send_draft when the outcome record cannot be written", (it) => {
    it.effect(
      "reports the refusal without calling Graph, flagged as not recorded",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ appendFailsFor: ["send-outcome"] });

        const output = yield* send;

        assert.isFalse(output.isFailure);
        if (isSendResult(output.result)) {
          assert.strictEqual(output.result.outcome, "refused");
          assert.deepStrictEqual(output.result.mismatches, ["version-unbound"]);
          assert.isFalse(output.result.auditRecorded);
        }
        const calls15 = yield* world.calls;
        assert.deepStrictEqual(sends(calls15), []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("delete_draft", (it) => {
    it.effect(
      "refuses a message this server did not create or that is not a draft, and deletes its own draft",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        const deleteDraft = toolkit
          .handle("m365_outbox_delete_draft", { draftId: DRAFT_ID })
          .pipe(Effect.flatMap(head));

        yield* world.script({ knownDraftIds: [] });
        const unrecorded = yield* deleteDraft;
        yield* world.script({
          draft: { ...storedDraft, isDraft: O.some(false) },
          records: [draftCreatedRecord([])],
        });
        const alreadySent = yield* deleteDraft;
        const calls16 = yield* world.calls;
        assert.notInclude(calls16, "deleteDraftMessage");
        yield* world.script({ draft: storedDraft });
        const own = yield* deleteDraft;

        assert.isTrue(unrecorded.isFailure);
        assert.isTrue(alreadySent.isFailure);
        assert.isFalse(own.isFailure);
        const calls17 = yield* world.calls;
        assertSome(A.last(calls17), "deleteDraftMessage");
        const records18 = yield* world.records;
        assertSome(
          O.map(A.last(records18), (record) => record._tag),
          "draft-deleted"
        );
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("event tools", (it) => {
    it.effect(
      "create and update events in the configured mailbox and audit both",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;

        const handle19 = yield* toolkit.handle("m365_outbox_create_event", eventParams);
        const created = yield* head(handle19);
        const handle20 = yield* toolkit.handle("m365_outbox_update_event", {
          eventId: EVENT_ID,
          subject: "Fixture event (moved)",
        });
        const updated = yield* head(handle20);

        assert.isFalse(created.isFailure);
        assert.isFalse(updated.isFailure);
        const calls21 = yield* world.calls;
        assert.deepStrictEqual(
          calls21,
          ["createEvent", "getEvent", "updateEvent"],
          "the update reads the event before it changes it"
        );
        const userIds22 = yield* world.userIds;
        assert.deepStrictEqual(userIds22, A.replicate(O.some(MAILBOX), 3));
        const records23 = yield* world.records;
        assert.deepStrictEqual(tags(records23), ["event-created", "event-updated"]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("update_event outside the send guard", (it) => {
    it.effect(
      "refuses an event this server did not create and an own event that gained an attendee, never patching",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        const updateEvent = toolkit
          .handle("m365_outbox_update_event", { eventId: EVENT_ID, subject: "Fixture event (moved)" })
          .pipe(Effect.flatMap(head));
        const reasonOf = (output: { readonly result: unknown }) =>
          isToolError(output.result) ? output.result.reason : O.none();
        const meeting = GraphEvent.make({
          attendees: O.some([
            GraphEventAttendee.make({
              emailAddress: GraphEmailAddress.makeOption({ address: O.some("guest@example.test") }),
              type: O.some("required"),
            }),
          ]),
          id: EVENT_ID,
        });

        const uncreatedAttendeelessEvent = yield* updateEvent;
        yield* world.script({ event: meeting, records: [eventCreatedRecord] });
        const gainedAttendee = yield* updateEvent;
        const refusedCalls = yield* world.calls;
        const refusedRecords = yield* world.records;
        yield* world.script({ event: GraphEvent.make({ attendees: O.some([]), id: EVENT_ID }) });
        const own = yield* updateEvent;

        assert.isTrue(uncreatedAttendeelessEvent.isFailure);
        assertSome(reasonOf(uncreatedAttendeelessEvent), "not-created-here");
        assert.isTrue(gainedAttendee.isFailure);
        assertSome(reasonOf(gainedAttendee), "has-attendees");
        if (isToolError(gainedAttendee.result)) {
          assert.isFalse(gainedAttendee.result.retryable);
          assert.notInclude(gainedAttendee.result.message, "guest@example.test");
        }
        assert.deepStrictEqual(refusedCalls, ["getEvent", "getEvent"]);
        assert.deepStrictEqual(tags(refusedRecords), ["event-created"]);
        assert.isFalse(own.isFailure);
        const calls24 = yield* world.calls;
        assert.deepStrictEqual(calls24, ["getEvent", "getEvent", "getEvent", "updateEvent"]);
        const records25 = yield* world.records;
        assert.deepStrictEqual(tags(records25), ["event-created", "event-updated"]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("the send verb", (it) => {
    it.effect(
      "is not reached by any tool while unbound sending is disabled",
      Effect.fnUntraced(function* () {
        const world = yield* seedRecordedDraft;
        yield* world.script({ draft: GraphMessage.make({ ...storedDraft, changeKey: O.some("draft-key-1") }) });
        const toolkit = yield* OutboxToolkit;
        const sendCalls = world.calls.pipe(Effect.map((calls) => A.length(sends(calls))));
        const failed = <A extends { readonly isFailure: boolean }, E, R>(
          invocation: Effect.Effect<Stream.Stream<A, E, R>, E, R>
        ): Effect.Effect<boolean, E, R> =>
          invocation.pipe(
            Effect.flatMap(head),
            Effect.map((output) => output.isFailure)
          );
        const firstInvocation = failed(toolkit.handle("m365_outbox_get_draft", { draftId: DRAFT_ID }));
        const sendParams1 = yield* sendParams;
        const invocationsDeleteLast = [
          ["m365_outbox_get_draft", firstInvocation],
          ["m365_outbox_send_draft", failed(toolkit.handle("m365_outbox_send_draft", sendParams1))],
          ["m365_outbox_create_event", failed(toolkit.handle("m365_outbox_create_event", eventParams))],
          ["m365_outbox_update_event", failed(toolkit.handle("m365_outbox_update_event", { eventId: EVENT_ID }))],
          ["m365_outbox_create_draft", failed(toolkit.handle("m365_outbox_create_draft", createDraftParams))],
          [
            "m365_outbox_create_reply_draft",
            failed(
              toolkit.handle("m365_outbox_create_reply_draft", {
                comment: "Synthetic comment for a fixture.",
                kind: "reply",
                messageId: "request",
              })
            ),
          ],
          [
            "m365_outbox_update_draft",
            failed(toolkit.handle("m365_outbox_update_draft", { draftId: DRAFT_ID, subject: "Fixture subject" })),
          ],
          ["m365_outbox_check_drafts", failed(toolkit.handle("m365_outbox_check_drafts", {}))],
          ["m365_outbox_delete_draft", failed(toolkit.handle("m365_outbox_delete_draft", { draftId: DRAFT_ID }))],
        ] as const;

        const observed = yield* Effect.forEach(
          invocationsDeleteLast,
          ([name, invocation]) =>
            Effect.gen(function* () {
              const before = yield* sendCalls;
              const invocation26 = yield* invocation;
              assert.isFalse(invocation26, name);
              return [name, (yield* sendCalls) - before] as const;
            }),
          { concurrency: 1 }
        );

        assert.deepStrictEqual(
          pipe(
            A.map(observed, ([name]) => name),
            A.sort(Order.String)
          ),
          pipe(R.keys(OutboxToolkit.tools), A.sort(Order.String))
        );
        assert.deepStrictEqual(
          A.filter(observed, ([, sent]) => sent > 0),
          []
        );
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft with an event pin", (it) => {
    it.effect(
      "records the observed event and reports stale only when a named field changed",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ event: pinnedEvent });

        const output = yield* createWithBasis(eventBasis);
        const records = yield* world.records;
        const calls = yield* world.calls;

        assert.isFalse(output.isFailure);
        assert.isTrue(isDraftCreated(output.result));
        if (isDraftCreated(output.result)) {
          assert.deepStrictEqual(
            A.map(output.result.basis, (pin) => pin.kind),
            ["event"]
          );
        }
        assert.deepStrictEqual(
          A.take(calls, 2),
          ["getEvent", "createDraftMessage"],
          "the pin is read before Graph is asked to create anything"
        );
        const record = A.findFirst(records, isDraftCreatedRecord);
        assertSome(
          O.map(record, ({ basis }) =>
            A.map(basis, (pin) =>
              pin.kind === "event"
                ? [pin.id, pin.view.subject, pin.view.start.dateTime, pin.view.start.timeZone, pin.changeKey]
                : []
            )
          ),
          [[EVENT_ID, "Hearing", "2030-01-15T09:00:00.0000000", "UTC", O.some("event-key-1")]]
        );

        const unchanged = yield* basisOfDraft;
        yield* world.script({
          event: GraphEvent.make({
            ...pinnedEvent,
            changeKey: O.some("event-key-2"),
            reminderMinutesBeforeStart: O.some(60),
          }),
        });
        const reminderAndChangeKeyEdited = yield* basisOfDraft;
        yield* world.script({
          event: GraphEvent.make({ ...pinnedEvent, start: eventAt("2030-01-15T08:00:00.0000000") }),
        });
        const moved = yield* basisOfDraft;
        yield* world.script({ eventFailure: O.some(M365Error.fromReason("throttled", { status: 429 })) });
        const failed = yield* basisOfDraft;
        yield* world.script({
          eventFailure: O.some(M365Error.fromReason("response status", { resource: "events", status: 404 })),
        });
        const deleted = yield* basisOfDraft;

        assertSome(unchanged, ["pinned-current", ["Current"]]);
        assertSome(reminderAndChangeKeyEdited, ["pinned-current", ["Current"]]);
        assertSome(moved, ["pinned-stale", [["start"]]]);
        assertSome(failed, ["pinned-unverified", ["Unreadable"]]);
        assertSome(deleted, ["pinned-stale", ["Gone"]]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft with a pin it cannot take", (it) => {
    it.effect(
      "refuses an unreadable pin and a series master with a typed reason and creates nothing",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ eventFailure: O.some(M365Error.fromReason("transport")) });
        const unreadable = yield* createWithBasis(eventBasis);
        yield* world.script({
          event: GraphEvent.make({ ...pinnedEvent, type: O.some("seriesMaster") }),
          eventFailure: O.none(),
        });
        const seriesMaster = yield* createWithBasis(eventBasis);

        assert.isTrue(unreadable.isFailure);
        assert.isTrue(seriesMaster.isFailure);
        assert.deepStrictEqual(
          A.map([unreadable.result, seriesMaster.result], (result) =>
            isToolError(result) ? O.getOrElse(result.reason, () => "") : ""
          ),
          ["basis-unreadable", "basis-series-master"]
        );
        const calls = yield* world.calls;
        assert.deepStrictEqual(calls, ["getEvent", "getEvent"]);
        const records = yield* world.records;
        assert.deepStrictEqual(records, []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft against an item changed since it was read", (it) => {
    it.effect(
      "refuses a moved start or a new reply with basis-changed and accepts an edit outside the view",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const reasonAndMessage = (result: unknown) =>
          isToolError(result) ? [O.getOrElse(result.reason, () => ""), result.message] : [];

        yield* world.script({
          event: GraphEvent.make({ ...pinnedEvent, start: eventAt("2030-01-15T08:00:00.0000000") }),
        });
        const moved = yield* createWithBasis(eventBasis);
        const callsAfterMoved = yield* world.calls;
        const recordsAfterMoved = yield* world.records;
        yield* world.script({
          calls: [],
          messages: [
            requestMessage,
            conversationMessage({ from: "counsel@example.test", id: "reply", received: "2030-01-11T09:00:00Z" }),
          ],
        });
        const replied = yield* createWithBasis(messageBasis);
        const callsAfterReplied = yield* world.calls;
        yield* world.script({
          calls: [],
          event: GraphEvent.make({
            ...pinnedEvent,
            categories: O.some(["Docket"]),
            changeKey: O.some("event-key-2"),
            reminderMinutesBeforeStart: O.some(60),
          }),
        });
        const outside = yield* createWithBasis(eventBasis);
        const records = yield* world.records;

        assert.isTrue(moved.isFailure);
        const [movedReason, movedMessage] = reasonAndMessage(moved.result);
        assert.strictEqual(movedReason, "basis-changed");
        assert.include(movedMessage, "start");
        assert.deepStrictEqual(callsAfterMoved, ["getEvent"]);
        assert.deepStrictEqual(recordsAfterMoved, []);
        assert.isTrue(replied.isFailure);
        const [repliedReason, repliedMessage] = reasonAndMessage(replied.result);
        assert.strictEqual(repliedReason, "basis-changed");
        assert.include(repliedMessage, "newestOtherReply");
        assert.notInclude(callsAfterReplied, "createDraftMessage");
        assert.isFalse(outside.isFailure);
        assert.deepStrictEqual(tags(records), ["draft-created"]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_draft with a message pin", (it) => {
    it.effect(
      "follows a moved message by its message id and reports a later reply from another sender",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ messages: [requestMessage] });

        const output = yield* createWithBasis(messageBasis);
        assert.isFalse(output.isFailure);

        yield* world.script({ calls: [], messages: [GraphMessage.make({ ...requestMessage, id: "request-moved" })] });
        const moved = yield* basisOfDraft;
        const recheckCalls = yield* world.calls;

        const later = (fields: { readonly from: string; readonly isDraft?: boolean }) =>
          world.script({
            messages: [
              requestMessage,
              conversationMessage({ ...fields, id: "later", received: "2030-01-11T09:00:00Z" }),
            ],
          });
        yield* later({ from: "MAILBOX@example.test" });
        const ownReply = yield* basisOfDraft;
        yield* later({ from: "counsel@example.test", isDraft: true });
        const laterDraft = yield* basisOfDraft;
        yield* later({ from: "counsel@example.test" });
        const otherReply = yield* basisOfDraft;

        assertSome(moved, ["pinned-current", ["Current"]]);
        assert.deepStrictEqual(
          recheckCalls,
          ["getMessage", "listMessageAttachments", "listMessages"],
          "the one getMessage is the draft's own read; the pin costs one list call and no get by id"
        );
        assertSome(ownReply, ["pinned-current", ["Current"]]);
        assertSome(laterDraft, ["pinned-current", ["Current"]]);
        assertSome(otherReply, ["pinned-stale", [["newestOtherReply"]]]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("get_draft of a draft without pins", (it) => {
    it.effect(
      "reports unpinned for a draft created with no basis and for one with no record",
      Effect.fnUntraced(function* () {
        const recordless = yield* basisOfDraft;
        const output = yield* createWithBasis([]);
        const created = yield* basisOfDraft;

        assert.isFalse(output.isFailure);
        assertSome(recordless, ["unpinned", []]);
        assertSome(created, ["unpinned", []]);
      })
    );
  });

  it("gives no tool a mailbox, user or attendee parameter", () => {
    const forbidden = ["attendees", "mailbox", "userId", "from", "sender"];
    const parameterKeys = (schema: unknown): ReadonlyArray<string> =>
      P.hasProperty(schema, "fields") && P.isObject(schema.fields) ? R.keys(schema.fields) : [];

    for (const tool of R.values(OutboxToolkit.tools)) {
      const keys = parameterKeys(tool.parametersSchema);
      assert.strictEqual(
        A.isReadonlyArrayEmpty(keys),
        tool.name === "m365_outbox_check_drafts",
        `${tool.name}: only check_drafts takes no parameter`
      );
      assert.deepStrictEqual(A.intersection(keys, forbidden), [], tool.name);
    }
  });

  it("requires a digest on every expected attachment", () => {
    const decode = S.decodeUnknownOption(OutboxToolkit.tools.m365_outbox_send_draft.parametersSchema);
    const expectWith = (attachment: Readonly<Record<string, unknown>>) => ({
      draftId: DRAFT_ID,
      expect: { attachments: [attachment], bcc: [], cc: [], subject: "Fixture subject", to: [] },
    });

    pipe(expectWith({ name: "fixture.pdf", sha256: digestOf(1), size: 16 }), decode, O.isSome, assertTrue);
    assertNone(decode(expectWith({ name: "fixture.pdf", size: 16 })));
  });
});
