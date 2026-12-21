/**
 * Rebuildable current-node projection for write-time identity lookups.
 * @internal
 */
import { $AgentMemoryStoreId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as MutableHashMap from "effect/MutableHashMap";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { contentHashOf } from "../NodeIdentity.digest.ts";
import {
  ContentHash,
  LogCursor,
  MemoryFilePath,
  NodeId,
  NodeKind,
  RevisionId,
  TombstoneContentHash,
} from "../NodeIdentity.models.ts";
import { applyEntries, makeProjection } from "./MarkdownProjection.ts";
import type { MemoryLog } from "../MemoryLog.service.ts";
import type { NodeCreated, NodeRetired, NodeRevised, NodeStatusChanged } from "../NodeEvent.events.ts";
import type { ProjectedNode } from "./MarkdownProjection.ts";

const $I = $AgentMemoryStoreId.create("internal/IdentityIndex");

/** Current node bytes and identity, without prevalence. */
export class IdentityRow extends S.Opaque<IdentityRow, { readonly brand: unique symbol }>()(
  S.Struct({
    node_id: NodeId,
    file_path: MemoryFilePath,
    kind: NodeKind,
    revision_id: RevisionId,
    content_hash: ContentHash,
    text: S.String,
    live: S.Literals([0, 1]),
  }).pipe(
    $I.annoteSchema("IdentityRow", {
      description: "One current node projected from the immutable journal for identity lookups.",
    })
  )
) {}

/** Creates a disposable projection table and its lookup indexes. */
export const createIdentityIndex = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS agent_memory_identity (node_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, kind TEXT NOT NULL, revision_id TEXT NOT NULL, content_hash TEXT NOT NULL, text TEXT NOT NULL, live INTEGER NOT NULL)`;
  yield* sql`CREATE INDEX IF NOT EXISTS agent_memory_identity_exact_idx ON agent_memory_identity (kind, content_hash, live)`;
  yield* sql`CREATE INDEX IF NOT EXISTS agent_memory_identity_file_idx ON agent_memory_identity (file_path, kind, live)`;
  yield* sql`CREATE TABLE IF NOT EXISTS agent_memory_identity_state (id INTEGER PRIMARY KEY CHECK(id=1), cursor INTEGER NOT NULL)`;
  yield* sql`INSERT OR IGNORE INTO agent_memory_identity_state (id,cursor) VALUES(1,0)`;
});

/** Advances only an already-contiguous projection in the writer transaction. */
export const advanceIdentityIndex = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE agent_memory_identity_state SET cursor=(SELECT MAX(sequence) FROM agent_memory_order) WHERE id=1 AND cursor=(SELECT MAX(sequence)-1 FROM agent_memory_order)`;
});

/** Projects a creation in the journal writer transaction. */
export const indexCreation = Effect.fnUntraced(function* (node: NodeCreated) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO agent_memory_identity ${sql.insert({ node_id: node.nodeId, file_path: node.filePath, kind: node.kind, revision_id: node.revisionId, content_hash: node.contentHash, text: node.text, live: 1 })}`;
});

/** Projects a revision or retirement in the journal writer transaction. */
export const indexRevision = Effect.fnUntraced(function* (node: NodeRevised | NodeStatusChanged | NodeRetired) {
  const sql = yield* SqlClient.SqlClient;
  if ("text" in node)
    yield* sql`UPDATE agent_memory_identity SET revision_id=${node.revisionId}, content_hash=${node.contentHash}, text=${node.text}, live=1 WHERE node_id=${node.nodeId}`;
  else
    yield* sql`UPDATE agent_memory_identity SET revision_id=${node.revisionId}, content_hash=${TombstoneContentHash}, text='', live=0 WHERE node_id=${node.nodeId}`;
});

const decodeCounts = S.decodeUnknownEffect(
  S.Array(S.Struct({ nodes: S.Natural, indexed: S.Natural, cursor: LogCursor, projected: LogCursor }))
);

/** Backfills a pre-P3 or explicitly cleared projection from the log alone. */
export const ensureIdentityIndex = Effect.fnUntraced(function* (log: MemoryLog["Service"]) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql.withTransaction(
    Effect.gen(function* () {
      const counts =
        yield* sql`SELECT (SELECT COUNT(*) FROM agent_memory_nodes) AS nodes, (SELECT COUNT(*) FROM agent_memory_identity) AS indexed, (SELECT COALESCE(MAX(sequence),0) FROM agent_memory_order) AS cursor, (SELECT cursor FROM agent_memory_identity_state WHERE id=1) AS projected`.pipe(
          Effect.flatMap(decodeCounts)
        );
      if (A.every(counts, (row) => row.nodes === row.indexed && row.cursor === row.projected)) return;
      const projection = makeProjection();
      const entries = yield* log.entriesAfter(LogCursor.make(0));
      yield* applyEntries(projection, entries);
      const nodes = projection.nodes.pipe(MutableHashMap.values, A.fromIterable);
      const rows = yield* Effect.forEach(
        nodes,
        Effect.fnUntraced(function* (node: ProjectedNode) {
          return {
            node_id: node.nodeId,
            file_path: node.filePath,
            kind: node.kind,
            revision_id: node.revisionId,
            content_hash: node.live ? yield* contentHashOf(node.text) : TombstoneContentHash,
            text: node.text,
            live: node.live ? 1 : 0,
          };
        }),
        { concurrency: 1 }
      );
      yield* sql`DELETE FROM agent_memory_identity`;
      for (const chunk of A.chunksOf(rows, 100)) yield* sql`INSERT INTO agent_memory_identity ${sql.insert(chunk)}`;
      yield* sql`UPDATE agent_memory_identity_state SET cursor=${projection.cursor} WHERE id=1`;
    })
  );
});
