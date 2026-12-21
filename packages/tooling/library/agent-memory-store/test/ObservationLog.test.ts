/**
 * Synthetic fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  LineageId,
  LogCursor,
  MemoryLog,
  MemoryLogLayer,
  makeMemorySqlClientLayer,
  NodeId,
  ObservationEvent,
  ObservationKind,
  ObservationLog,
  ObservationLogLayer,
} from "@beep/agent-memory-store";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { isBunRuntime, TestPlatform, tempDirectory } from "./projector-support.ts";

const nodeId = NodeId.make("018f9c3e-7d2a-7b4c-9e1f-000000000001");
const other = NodeId.make("018f9c3e-7d2a-7b4c-9e1f-000000000002");
const event = (kind: ObservationKind, lineage: string) =>
  ObservationEvent.make({ kind, nodeId, lineage: LineageId.make(lineage), at: DateTime.makeUnsafe(0) });

it.layer(TestPlatform, { timeout: "30 seconds" })("observation fixtures", (it) => {
  describe.skipIf(!isBunRuntime)("AC-5 shared-client isolation", () => {
    const shared = Layer.mergeAll(MemoryLogLayer, ObservationLogLayer).pipe(
      Layer.provideMerge(makeMemorySqlClientLayer({ filename: ":memory:" }))
    );
    it.layer(shared, { timeout: "30 seconds" })("isolated journals", (it) => {
      it.effect("AC-5 observation journal stays separate when layers share one SQL client", () =>
        Effect.gen(function* () {
          const log = yield* MemoryLog;
          const sql = yield* SqlClient.SqlClient;
          const observations = yield* ObservationLog;
          yield* observations.observe(event("read", "shared-client-lineage"));
          expect(yield* observations.distinctLineageCount(nodeId)).toBe(1);
          expect(yield* log.cursor).toBe(0);
          expect(yield* log.entriesAfter(LogCursor.make(0))).toEqual([]);
          expect(yield* sql`SELECT event FROM agent_memory_journal`).toEqual([]);
          expect(yield* sql`SELECT event FROM agent_memory_observations`).toHaveLength(1);
        })
      );
    });
  });

  describe.skipIf(!isBunRuntime)("AC-5 typed durable observation log", () => {
    it.effect("counts distinct lineages across kinds and layer rebuilds", () =>
      Effect.gen(function* () {
        const root = yield* tempDirectory("beep-observation-");
        const client = makeMemorySqlClientLayer({ filename: `${root}/observations.sqlite` });
        const layer = ObservationLogLayer.pipe(Layer.provide(client));
        yield* Effect.gen(function* () {
          const observations = yield* ObservationLog;
          expect(yield* observations.distinctLineageCount(nodeId)).toBe(0);
          for (const kind of ObservationKind.literals) {
            yield* observations.observe(event(kind, "lineage-a"));
            yield* observations.observe(event(kind, "lineage-a"));
          }
          yield* observations.observe(event("write", "lineage-b"));
          expect(yield* observations.distinctLineageCount(nodeId)).toBe(2);
          expect(yield* observations.distinctLineageCount(other)).toBe(0);
        }).pipe(Effect.provide(layer));
        yield* Effect.gen(function* () {
          const rebuilt = yield* ObservationLog;
          expect(yield* rebuilt.distinctLineageCount(nodeId)).toBe(2);
          yield* rebuilt.observe(event("update", "lineage-c"));
          expect(yield* rebuilt.distinctLineageCount(nodeId)).toBe(3);
        }).pipe(Effect.provide(layer));
        expect(S.is(ObservationEvent)({ ...event("read", "lineage-a"), kind: "rank" })).toBe(false);
      })
    );
  });

  it.effect("AC-5 every admission and retrieval dependency excludes observations and counts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* path.fromFileUrl(new URL("../src/", import.meta.url));
      const visited: Array<string> = [];
      const visit = Effect.fnUntraced(function* (
        file: string
      ): Effect.fn.Return<void, import("effect/PlatformError").PlatformError> {
        if (visited.includes(file)) return;
        expect(file).not.toMatch(/(?:ObservationLog|ObservationCount)/);
        visited.push(file);
        const source = yield* fs.readFileString(`${root}${file}`);
        expect(source).not.toMatch(/\.\s*(?:distinctLineageCount|lineageCount)\s*\(/);
        for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
          const dependency = match[1];
          if (dependency !== undefined) yield* visit(path.normalize(path.join(path.dirname(file), dependency)));
        }
      });
      for (const entry of [
        "Admission.layer.ts",
        "Recall.service.ts",
        "Reranker.service.ts",
        "MemoryIndexes.service.ts",
      ])
        yield* visit(entry);
      expect(visited.length).toBeGreaterThan(12);
    })
  );
});
