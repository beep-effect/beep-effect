import { GraphMessage, M365Error } from "@beep/m365";
import {
  makeOutboxToolkitHandlers,
  OutboxAuditRecord,
  OutboxDraftCreatedRecord,
  OutboxDraftResponseSource,
  OutboxDraftUpdated,
  OutboxDraftUpdatedRecord,
  OutboxReplyDraftCreated,
  OutboxToolError,
  OutboxToolkit,
} from "@beep/m365-mcp";
import { it } from "@beep/test-runner";
import { assert, describe } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  DRAFT_ID,
  draftCreatedRecord,
  FIXTURE_CONTENT,
  fixtureFile,
  OutboxWorld,
  OutboxWorldServices,
  SETTINGS,
  sha256Of,
  sourceContent,
  storedDraft,
  storedFile,
} from "./OutboxWorld.fixture.ts";
import type { OutboxCreateReplyDraftParams } from "@beep/m365-mcp";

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
const journalText = S.encodeEffect(S.fromJsonString(S.Array(OutboxAuditRecord)));
const isToolError = S.is(OutboxToolError);
const isReplyDraftCreated = S.is(OutboxReplyDraftCreated);
const isDraftUpdated = S.is(OutboxDraftUpdated);
const isDraftCreatedRecord = S.is(OutboxDraftCreatedRecord);
const isDraftUpdatedRecord = S.is(OutboxDraftUpdatedRecord);

const tags = A.map((record: OutboxAuditRecord) => record._tag);
const reasonOf = (output: { readonly result: unknown }) =>
  isToolError(output.result) ? output.result.reason : O.none();

const replyParams = {
  attachmentPaths: ["/staging/one.pdf"],
  comment: "Synthetic comment for a fixture.",
  kind: "reply",
  messageId: "request",
} as const;

const forwardParams = { ...replyParams, kind: "forward", to: ["onward@example.test"] } as const;

const versionedDraft = GraphMessage.make({ ...storedDraft, changeKey: O.some("draft-key-1") });

const replyRecord = OutboxDraftCreatedRecord.make({
  ...draftCreatedRecord([]),
  responseTo: OutboxDraftResponseSource.makeOption({ kind: "reply", messageId: "request" }),
});

const seedVersionedDraft = Effect.gen(function* () {
  const world = yield* OutboxWorld;
  yield* world.script({ draft: versionedDraft, records: [draftCreatedRecord([])] });
  return world;
});

const createReply = Effect.fn("createReply")(function* (params: typeof OutboxCreateReplyDraftParams.Encoded) {
  const toolkit = yield* OutboxToolkit;
  const handle = yield* toolkit.handle("m365_outbox_create_reply_draft", params);
  return yield* head(handle);
});

const updateSubject = Effect.gen(function* () {
  const toolkit = yield* OutboxToolkit;
  const handle = yield* toolkit.handle("m365_outbox_update_draft", {
    draftId: DRAFT_ID,
    subject: "Fixture subject, corrected",
  });
  return yield* head(handle);
});

describe("@beep/m365-mcp outbox reply drafts and draft updates", () => {
  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_reply_draft for a reply", (it) => {
    it.effect(
      "lets Microsoft 365 address the draft, attaches the files and records which message it answers",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;

        const output = yield* createReply(replyParams);
        const records = yield* world.records;
        const calls = yield* world.calls;

        assert.isFalse(output.isFailure);
        assert.isTrue(isReplyDraftCreated(output.result));
        if (isReplyDraftCreated(output.result)) {
          assert.strictEqual(output.result.draftId, DRAFT_ID);
          assert.deepStrictEqual(output.result.to, ["counsel@example.test"]);
          assert.deepStrictEqual(output.result.cc, []);
          assert.strictEqual(output.result.subject, "RE: Fixture subject");
          assert.strictEqual(output.result.unverifiedAttachmentCount, 0);
          assert.deepStrictEqual(
            A.map(output.result.attachments, (attachment) => [attachment.name, attachment.size, attachment.sha256]),
            [["one.pdf", 16, yield* sha256Of(sourceContent(0))]]
          );
        }
        assert.notProperty(output.encodedResult, "comment");
        assert.deepStrictEqual(calls, [
          "createResponseDraft",
          "addMessageAttachment",
          "listMessageAttachments",
          "downloadMessageAttachment",
        ]);
        assert.deepStrictEqual(tags(records), ["draft-created"]);
        const record = A.findFirst(records, isDraftCreatedRecord);
        assertSome(
          O.flatMap(record, ({ responseTo }) => O.map(responseTo, ({ kind, messageId }) => `${kind}:${messageId}`)),
          "reply:request"
        );
        assertSome(
          O.map(record, ({ to }) => A.join(to, ",")),
          "counsel@example.test"
        );
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })(
    "create_reply_draft with the wrong recipients for its kind",
    (it) => {
      it.effect(
        "refuses a forward without recipients and a reply with them before any Graph call",
        Effect.fnUntraced(function* () {
          const world = yield* OutboxWorld;

          const bareForward = yield* createReply({ ...replyParams, kind: "forward" });
          const addressedReply = yield* createReply({ ...replyParams, to: ["onward@example.test"] });
          const addressedReplyAll = yield* createReply({
            ...replyParams,
            kind: "reply-all",
            to: ["onward@example.test"],
          });
          const calls = yield* world.calls;
          const records = yield* world.records;

          assert.isTrue(bareForward.isFailure);
          assertSome(reasonOf(bareForward), "recipients-required");
          assert.isTrue(addressedReply.isFailure);
          assertSome(reasonOf(addressedReply), "recipients-not-allowed");
          assertSome(reasonOf(addressedReplyAll), "recipients-not-allowed");
          assert.deepStrictEqual(calls, []);
          assert.deepStrictEqual(records, []);
        })
      );
    }
  );

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_reply_draft for a forward", (it) => {
    it.effect(
      "keeps the original's files, hashes the ones it can and counts the ones it cannot",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({
          responseFiles: [
            fixtureFile,
            {
              ...storedFile({ content: FIXTURE_CONTENT, name: "item.msg" }),
              odataType: "#microsoft.graph.itemAttachment",
            },
          ],
        });

        const output = yield* createReply(forwardParams);
        const records = yield* world.records;

        assert.isFalse(output.isFailure);
        assert.isTrue(isReplyDraftCreated(output.result));
        if (isReplyDraftCreated(output.result)) {
          assert.deepStrictEqual(output.result.to, ["onward@example.test"]);
          assert.strictEqual(output.result.subject, "FW: Fixture subject");
          assert.strictEqual(output.result.unverifiedAttachmentCount, 1);
          assert.deepStrictEqual(
            A.map(output.result.attachments, (attachment) => attachment.name),
            ["fixture.pdf", "one.pdf"]
          );
        }
        const resultText = yield* jsonText(output.encodedResult);
        assert.notInclude(resultText, "item.msg");
        assertSome(
          O.map(A.findFirst(records, isDraftCreatedRecord), ({ attachments }) => A.length(attachments)),
          2
        );
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("create_reply_draft whose upload does not round-trip", (it) => {
    it.effect(
      "deletes the draft when the stored bytes differ from the local files and records nothing",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ corruptUploads: true });

        const output = yield* createReply(replyParams);
        const calls = yield* world.calls;
        const records = yield* world.records;

        assert.isTrue(output.isFailure);
        assertSome(reasonOf(output), "round-trip-mismatch");
        assertSome(A.last(calls), "deleteDraftMessage");
        assert.deepStrictEqual(records, []);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })(
    "create_reply_draft whose audit record cannot be written",
    (it) => {
      it.effect(
        "deletes the draft it created",
        Effect.fnUntraced(function* () {
          const world = yield* OutboxWorld;
          yield* world.script({ appendFailsFor: ["draft-created"] });

          const output = yield* createReply(replyParams);
          const calls = yield* world.calls;

          assert.isTrue(output.isFailure);
          assertSome(A.last(calls), "deleteDraftMessage");
        })
      );
    }
  );

  it.layer(HandlersLayer, { timeout: "10 seconds" })("update_draft", (it) => {
    it.effect(
      "changes only the named fields against the version it read and records the change without a body",
      Effect.fnUntraced(function* () {
        const world = yield* seedVersionedDraft;
        const toolkit = yield* OutboxToolkit;

        const handle = yield* toolkit.handle("m365_outbox_update_draft", {
          body: { content: "Synthetic replacement body.", contentType: "text" },
          cc: [],
          draftId: DRAFT_ID,
          subject: "Fixture subject, corrected",
        });
        const output = yield* head(handle);
        const records = yield* world.records;
        const calls = yield* world.calls;

        assert.isFalse(output.isFailure);
        assert.isTrue(isDraftUpdated(output.result));
        if (isDraftUpdated(output.result)) {
          assert.strictEqual(output.result.subject, "Fixture subject, corrected");
          assert.deepStrictEqual(output.result.cc, []);
          assert.deepStrictEqual(output.result.to, ["first@example.test"]);
        }
        assert.deepStrictEqual(calls, ["getMessage", "updateDraftMessage"]);
        assert.deepStrictEqual(tags(records), ["draft-created", "draft-updated"]);
        const record = A.findFirst(records, isDraftUpdatedRecord);
        assertSome(
          O.map(record, ({ bodyChanged }) => bodyChanged),
          true
        );
        assertSome(
          O.flatMap(record, ({ subject }) => subject),
          "Fixture subject, corrected"
        );
        assertSome(
          O.flatMap(record, ({ cc }) => O.map(cc, A.length)),
          0
        );
        assertNone(O.flatMap(record, ({ to }) => to));
        const journal = yield* journalText(records);
        assert.notInclude(journal, "Synthetic replacement body.");
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("update_draft that must not change the draft", (it) => {
    it.effect(
      "refuses a draft it did not create, an empty change, a reply body, a sent message and a draft with no version",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        const toolkit = yield* OutboxToolkit;
        yield* world.script({ draft: versionedDraft });

        const notCreatedHere = yield* updateSubject;
        const callsBeforeAnyRecord = yield* world.calls;
        yield* world.script({ records: [draftCreatedRecord([])] });
        const nothingToChange = yield* toolkit
          .handle("m365_outbox_update_draft", { draftId: DRAFT_ID })
          .pipe(Effect.flatMap(head));
        yield* world.script({ records: [replyRecord] });
        const replyBody = yield* toolkit
          .handle("m365_outbox_update_draft", {
            body: { content: "Synthetic replacement body.", contentType: "text" },
            draftId: DRAFT_ID,
          })
          .pipe(Effect.flatMap(head));
        const callsBeforeAnyRead = yield* world.calls;
        yield* world.script({ draft: GraphMessage.make({ ...versionedDraft, isDraft: O.some(false) }) });
        const notADraft = yield* updateSubject;
        yield* world.script({ draft: storedDraft });
        const versionUnknown = yield* updateSubject;
        const calls = yield* world.calls;
        const records = yield* world.records;

        assertSome(reasonOf(notCreatedHere), "not-created-here");
        assert.deepStrictEqual(callsBeforeAnyRecord, []);
        assertSome(reasonOf(nothingToChange), "nothing-to-change");
        assertSome(reasonOf(replyBody), "reply-body");
        assert.deepStrictEqual(callsBeforeAnyRead, []);
        assertSome(reasonOf(notADraft), "not-a-draft");
        assertSome(reasonOf(versionUnknown), "version-unknown");
        assert.deepStrictEqual(calls, ["getMessage", "getMessage"]);
        assert.deepStrictEqual(tags(records), ["draft-created"]);
      })
    );

    it.effect(
      "lets a reply draft's subject and recipients change",
      Effect.fnUntraced(function* () {
        const world = yield* OutboxWorld;
        yield* world.script({ draft: versionedDraft, records: [replyRecord] });

        const output = yield* updateSubject;

        assert.isFalse(output.isFailure);
        assert.isTrue(isDraftUpdated(output.result));
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })("update_draft against a draft edited since it was read", (it) => {
    it.effect(
      "reports changed-since-read and records nothing",
      Effect.fnUntraced(function* () {
        const world = yield* seedVersionedDraft;
        yield* world.script({
          updateFailure: O.some(M365Error.fromReason("response status", { resource: "messages", status: 412 })),
        });

        const output = yield* updateSubject;
        const records = yield* world.records;

        assert.isTrue(output.isFailure);
        assertSome(reasonOf(output), "changed-since-read");
        assert.deepStrictEqual(tags(records), ["draft-created"]);
      })
    );
  });

  it.layer(HandlersLayer, { timeout: "10 seconds" })(
    "update_draft whose outcome Microsoft 365 did not confirm",
    (it) => {
      it.effect(
        "is never retryable, so the caller reads the draft instead of repeating the change",
        Effect.fnUntraced(function* () {
          const world = yield* seedVersionedDraft;
          yield* world.script({
            updateFailure: O.some(M365Error.fromReason("ambiguous write", { resource: "messages" })),
          });

          const output = yield* updateSubject;
          const calls = yield* world.calls;

          assert.isTrue(output.isFailure);
          assert.isTrue(isToolError(output.result) && !output.result.retryable);
          assert.deepStrictEqual(calls, ["getMessage", "updateDraftMessage"]);
        })
      );
    }
  );

  it.layer(HandlersLayer, { timeout: "10 seconds" })("update_draft whose audit record cannot be written", (it) => {
    it.effect(
      "says the draft was updated and must not be updated again",
      Effect.fnUntraced(function* () {
        const world = yield* seedVersionedDraft;
        yield* world.script({ appendFailsFor: ["draft-updated"] });

        const output = yield* updateSubject;
        const calls = yield* world.calls;

        assert.isTrue(output.isFailure);
        assertSome(reasonOf(output), "audit");
        if (isToolError(output.result)) {
          assert.include(output.result.message, "The draft was updated");
          assert.isFalse(output.result.retryable);
        }
        assertSome(A.last(calls), "updateDraftMessage");
      })
    );
  });
});
