/**
 * Synthetic write-path fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  FileEdit,
  LineageId,
  LogCursor,
  MemoryFilePath,
  NodeCreatedEvent,
  NodeRetired,
  NodeRevisedEvent,
  revisionIdOf,
  StatusFields,
  seededNodeIdMinter,
  TombstoneContentHash,
  WriteIdentified,
  WriteIdentifiedEvent,
  WriteIdentity,
  writeEdits,
} from "@beep/agent-memory-store";
import { ensureIdentityIndex } from "@beep/agent-memory-store/internal/IdentityIndex";
import { PosixPath } from "@beep/schema";
import { describe, expect, it } from "@effect/vitest";
import { assertFailure, assertSome, assertSuccess } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";
import { insertEvent, isBunRuntime, TestPlatform, tempDirectory } from "./projector-support.ts";
import { openWritingStore } from "./write-path-support.ts";

const statusFields = StatusFields.make({ lifecycles: [] });
const options = { author: LineageId.make("p3-synthetic-writer"), statusFields, mintNodeId: seededNodeIdMinter(350) };
const exact = "Public goal evidence remains attached to the retained claim.\n";
const near = "Evidence remains attached to the retained public goal claim.\n";
const created = S.decodeUnknownEffect(NodeCreatedEvent.payloadSchemaBinary);
const revised = S.decodeUnknownEffect(NodeRevisedEvent.payloadSchemaBinary);
const identified = S.decodeUnknownEffect(WriteIdentifiedEvent.payloadSchemaBinary);
const identityEquivalence = S.toEquivalence(WriteIdentified);

describe.skipIf(!isBunRuntime)("AC-7 exact deferral preserves every physical write", () => {
  it.layer(TestPlatform, { timeout: "30 seconds" })("write fixtures", (it) => {
    it.effect(
      "at least 70% of duplicate claims defer, 0 bytes dropped; flags survive restart",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* tempDirectory("beep-p3-dedupe-");
          const root = PosixPath.make(`${directory}/memory`);
          const database = `${directory}/store.sqlite`;
          yield* fs.makeDirectory(root);
          yield* fs.writeFileString(`${root}/notes.md`, exact);
          const store = yield* openWritingStore(database, statusFields);
          const base = yield* store.projector.importFolder(root);
          const paragraphs = A.makeBy(130, (i) => (i < 100 ? exact : near));
          const text = A.join(paragraphs, "\n");
          const result = yield* writeEdits(
            root,
            base,
            [FileEdit.cases.created.make({ path: "duplicates.md", text })],
            options
          ).pipe(Effect.provideContext(store.context));
          const deferrals = A.filter(result.write.outcomes, (outcome) => outcome.outcome === "deferred");
          const first = A.getUnsafe(result.write.outcomes, 0);
          expect(first.outcome).toBe("deferred");
          if (first.outcome === "deferred") {
            const original = A.getUnsafe(A.getUnsafe(base.files, 0).nodes, 0);
            expect(first.nodeId).toBe(original.nodeId);
          }
          expect(deferrals.length / 130).toBeGreaterThanOrEqual(0.7);
          expect(
            A.every(result.write.outcomes, (outcome) => outcome.outcome === "landed" || outcome.outcome === "deferred")
          ).toBe(true);
          const fileText10 = yield* fs.readFileString(`${root}/duplicates.md`);
          expect(fileText10).toBe(text);
          const entries = yield* store.log.entriesAfter(LogCursor.make(0));
          const nodes = yield* Effect.forEach(
            A.filter(entries, (entry) => entry.event === "NodeCreated"),
            (entry) => created(entry.payload),
            { concurrency: 1 }
          );
          const identities = yield* Effect.forEach(
            A.filter(entries, (entry) => entry.event === "WriteIdentified"),
            (entry) => identified(entry.payload),
            { concurrency: 1 }
          );
          const submitted = A.filter(
            nodes,
            (node) => node.filePath === MemoryFilePath.make("duplicates.md") && node.kind !== "gap"
          );
          expect(submitted.length).toBe(130);
          for (const outcome of deferrals) {
            if (outcome.outcome !== "deferred") {
              continue;
            }
            const target = A.findFirst(nodes, (node) => node.nodeId === outcome.nodeId);
            assertSome(
              O.map(target, (node) => node.contentHash),
              outcome.contentHash
            );
          }

          const nearNode = A.findFirst(
            identities,
            (record) =>
              record.flags.length > 0 &&
              A.some(submitted, (node) => node.nodeId === record.nodeId && Str.trim(node.text) === Str.trim(near))
          );
          assertSome(
            O.map(nearNode, (record) => record.flags.length > 0),
            true
          );
          const sql = Context.get(store.context, SqlClient.SqlClient);
          yield* sql`DELETE FROM agent_memory_identity`;
          const rebuilt = yield* openWritingStore(database, statusFields);
          const reexported = yield* rebuilt.projector.exportFolder(root);
          const file = A.findFirst(reexported.files, (file) => file.path === "duplicates.md");
          assertSome(
            O.map(file, (file) =>
              A.join(
                A.map(file.nodes, (node) => node.anchor.anchor.quote),
                ""
              )
            ),
            text
          );
          const held9 = yield* rebuilt.admission.held;
          expect(held9).toEqual([]);
          const afterIndexRebuild = yield* writeEdits(
            root,
            reexported,
            [FileEdit.cases.created.make({ path: "rebuilt.md", text: exact })],
            { ...options, mintNodeId: seededNodeIdMinter(352) }
          ).pipe(Effect.provideContext(rebuilt.context));
          expect(A.some(afterIndexRebuild.write.outcomes, (outcome) => outcome.outcome === "deferred")).toBe(true);
          const rebuiltSql = Context.get(rebuilt.context, SqlClient.SqlClient);
          const beforeRollback = yield* rebuilt.log.cursor;
          const rollbackNode = seededNodeIdMinter(901)();
          const rollback = yield* insertEvent(
            rollbackNode,
            O.none(),
            MemoryFilePath.make("rollback.md"),
            "paragraph",
            "Uncommitted fixture."
          );
          const actual8 = yield* rebuiltSql
            .withTransaction(Effect.andThen(rebuilt.log.append(rollback.event), Effect.fail("synthetic-rollback")))
            .pipe(Effect.result);
          assertFailure(actual8, "synthetic-rollback");
          const cursor7 = yield* rebuilt.log.cursor;
          expect(cursor7).toBe(beforeRollback);
          const actual6 = yield* rebuilt.log.heads(rollbackNode);
          expect(actual6).toEqual([]);
          const rows5 = yield* rebuiltSql`SELECT * FROM agent_memory_identity WHERE node_id=${rollbackNode}`;
          expect(rows5).toEqual([]);
          yield* rebuiltSql`UPDATE agent_memory_identity SET revision_id=${Str.repeat("b", 64)}`;
          yield* rebuiltSql`UPDATE agent_memory_identity_state SET cursor=0 WHERE id=1`;
          const afterStaleRebuild = yield* writeEdits(
            root,
            afterIndexRebuild.exported,
            [FileEdit.cases.created.make({ path: "stale.md", text: exact })],
            { ...options, mintNodeId: seededNodeIdMinter(353) }
          ).pipe(Effect.provideContext(rebuilt.context));
          expect(A.some(afterStaleRebuild.write.outcomes, (outcome) => outcome.outcome === "deferred")).toBe(true);
          const rows4 =
            yield* rebuiltSql`SELECT COUNT(*) AS stale FROM agent_memory_heads h JOIN agent_memory_identity i ON h.node_id=i.node_id WHERE h.revision_id<>i.revision_id`;
          expect(rows4).toEqual([{ stale: 0 }]);
        }),
      { timeout: 60000 }
    );

    it.effect("rebuilds an empty journal projection and preserves tombstones when backfilling", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* tempDirectory("beep-p3-tombstone-rebuild-");
        const root = PosixPath.make(`${directory}/memory`);
        yield* fs.makeDirectory(root);
        const store = yield* openWritingStore(`${directory}/store.sqlite`, statusFields);
        yield* store.projector.importFolder(root);
        const sql = Context.get(store.context, SqlClient.SqlClient);
        yield* sql`UPDATE agent_memory_identity_state SET cursor=0 WHERE id=1`;
        yield* ensureIdentityIndex(store.log).pipe(Effect.provideContext(store.context));
        const rows3 = yield* sql`SELECT * FROM agent_memory_identity`;
        expect(rows3).toEqual([]);
        const nodeId = seededNodeIdMinter(902)();
        const inserted = yield* insertEvent(
          nodeId,
          O.none(),
          MemoryFilePath.make("retired.md"),
          "paragraph",
          "Temporary public fixture.\n"
        );
        yield* store.log.append(inserted.event);
        const revisionId = yield* revisionIdOf(nodeId, [inserted.revisionId], TombstoneContentHash);
        yield* store.log.append({
          _tag: "NodeRetired",
          payload: NodeRetired.make({ nodeId, revisionId, parents: [inserted.revisionId], author: options.author }),
        });
        yield* sql`DELETE FROM agent_memory_identity`;
        yield* ensureIdentityIndex(store.log).pipe(Effect.provideContext(store.context));
        const rows2 = yield* sql`SELECT text, live, content_hash FROM agent_memory_identity WHERE node_id=${nodeId}`;
        expect(rows2).toEqual([{ text: "", live: 0, content_hash: TombstoneContentHash }]);
      })
    );

    it.effect("AC-4 captured edits persist continuation on their verified node", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* tempDirectory("beep-p3-capture-");
        const root = PosixPath.make(`${directory}/memory`);
        yield* fs.makeDirectory(root);
        yield* fs.writeFileString(`${root}/notes.md`, exact);
        const store = yield* openWritingStore(`${directory}/store.sqlite`, statusFields);
        const base = yield* store.projector.importFolder(root);
        const text = `${Str.trimEnd(exact)} A new checkpoint.\n`;
        const result = yield* writeEdits(root, base, [FileEdit.cases.edited.make({ path: "notes.md", text })], {
          ...options,
          mintNodeId: seededNodeIdMinter(351),
        }).pipe(Effect.provideContext(store.context));
        expect(result.write.outcomes).toHaveLength(1);
        const entries = yield* store.log.entriesAfter(base.cursor);
        const revisions = yield* Effect.forEach(
          A.filter(entries, (entry) => entry.event === "NodeRevised"),
          (entry) => revised(entry.payload),
          { concurrency: 1 }
        );
        expect(revisions).toHaveLength(1);
        const revision = A.getUnsafe(revisions, 0);
        const identities = yield* Effect.forEach(
          A.filter(entries, (entry) => entry.event === "WriteIdentified"),
          (entry) => identified(entry.payload),
          { concurrency: 1 }
        );
        const record = A.findFirst(
          identities,
          (record) => record.nodeId === revision.nodeId && record.revisionId === revision.revisionId
        );
        assertSome(
          O.map(record, (record) => record.identity),
          WriteIdentity.cases.continued.make({ nodeId: revision.nodeId, tier: "operation" })
        );
        const fileText1 = yield* fs.readFileString(`${root}/notes.md`);
        expect(fileText1).toBe(text);
      })
    );
  });
});

it.prop(
  "identity companion binary roundtrips preserve decisions and advisory flags",
  [Arbitrary.schema(WriteIdentified)],
  ([record]) => {
    const encoded = S.encodeResult(WriteIdentifiedEvent.payloadSchemaBinary)(record);
    const decoded = Result.flatMap(encoded, S.decodeUnknownResult(WriteIdentifiedEvent.payloadSchemaBinary));
    assertSuccess(
      Result.map(decoded, (value) => identityEquivalence(value, record)),
      true
    );
  },
  { arbitrary: { runs: 100 } }
);
