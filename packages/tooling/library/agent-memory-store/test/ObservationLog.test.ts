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
import { $AgentMemoryStoreId } from "@beep/identity/packages";
import { describe, expect, it } from "@effect/vitest";
import { assertFailure } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";
import * as Tracer from "effect/Tracer";
import { isBunRuntime, TestPlatform, tempDirectory } from "./projector-support.ts";

const $I = $AgentMemoryStoreId.create("test/ObservationLog.test");
const QueryPlans = S.Array(S.Struct({ detail: S.String })).pipe(
  $I.annoteSchema("QueryPlans", {
    description: "SQLite query-plan details for the observation journal index assertion.",
  })
);
const decodeQueryPlans = S.decodeUnknownEffect(QueryPlans);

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
          const lineageCount25 = yield* observations.distinctLineageCount(nodeId);
          expect(lineageCount25).toBe(1);
          const cursor24 = yield* log.cursor;
          expect(cursor24).toBe(0);
          const actual23 = yield* log.entriesAfter(LogCursor.make(0));
          expect(actual23).toEqual([]);
          const rows22 = yield* sql`SELECT event FROM agent_memory_journal`;
          expect(rows22).toEqual([]);
          const rows21 = yield* sql`SELECT event FROM agent_memory_observations`;
          expect(rows21).toHaveLength(1);
        })
      );
      it.effect("uses the node journal index and excludes unrelated payloads across repeated count cycles", () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const observations = yield* ObservationLog;
          const baseline = yield* observations.distinctLineageCount(nodeId);
          const spans: Array<Tracer.Span> = [];
          const tracer = Tracer.make({
            span(options) {
              const span = new Tracer.NativeSpan(options);
              spans.push(span);
              return span;
            },
          });
          for (let cycle = 0; cycle < 4; cycle++) {
            const lineage = `target-cycle-${cycle}`;
            yield* observations.observe(event("read", lineage));
            yield* observations.observe(event("update", lineage));
            for (let index = 0; index < 40; index++) {
              yield* observations.observe(
                ObservationEvent.make({ ...event("write", `unrelated-${cycle}-${index}`), nodeId: other })
              );
            }
            const lineageCount20 = yield* observations.distinctLineageCount(nodeId).pipe(Effect.withTracer(tracer));
            expect(lineageCount20).toBe(baseline + cycle + 1);
          }
          const statements = A.filter(
            A.map(spans, (span) => span.attributes.get("db.query.text")),
            S.is(S.String)
          );
          expect(statements).toHaveLength(4);
          for (const statement of statements) {
            expect(statement).toMatch(
              /SELECT payload FROM agent_memory_observations WHERE event='Observed' AND primary_key=/
            );
          }
          const query =
            yield* sql`EXPLAIN QUERY PLAN SELECT payload FROM agent_memory_observations WHERE event='Observed' AND primary_key=${nodeId}`;
          const plans = yield* decodeQueryPlans(query);
          expect(plans).toHaveLength(1);
          expect(plans[0]?.detail).toMatch(/SEARCH.*agent_memory_observations_event_idx.*event=.*primary_key=/);
          yield* sql`UPDATE agent_memory_observations SET payload=X'00' WHERE primary_key=${other}`;
          const lineageCount19 = yield* observations.distinctLineageCount(nodeId);
          expect(lineageCount19).toBe(baseline + 4);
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
        yield* Effect.scoped(
          Effect.gen(function* () {
            const context = yield* Layer.build(layer);
            const observations = Context.get(context, ObservationLog);
            const lineageCount18 = yield* observations.distinctLineageCount(nodeId);
            expect(lineageCount18).toBe(0);
            for (const kind of ObservationKind.literals) {
              yield* observations.observe(event(kind, "lineage-a"));
              yield* observations.observe(event(kind, "lineage-a"));
            }
            yield* observations.observe(event("write", "lineage-b"));
            const lineageCount17 = yield* observations.distinctLineageCount(nodeId);
            expect(lineageCount17).toBe(2);
            const lineageCount16 = yield* observations.distinctLineageCount(other);
            expect(lineageCount16).toBe(0);
          })
        );
        yield* Effect.scoped(
          Effect.gen(function* () {
            const context = yield* Layer.build(layer);
            const rebuilt = Context.get(context, ObservationLog);
            const lineageCount15 = yield* rebuilt.distinctLineageCount(nodeId);
            expect(lineageCount15).toBe(2);
            yield* rebuilt.observe(event("update", "lineage-c"));
            const lineageCount14 = yield* rebuilt.distinctLineageCount(nodeId);
            expect(lineageCount14).toBe(3);
          })
        );
        expect(S.is(ObservationEvent)({ ...event("read", "lineage-a"), kind: "rank" })).toBe(false);
      })
    );
  });

  describe.skipIf(!isBunRuntime)("typed observation failures", () => {
    const layer = ObservationLogLayer.pipe(Layer.provideMerge(makeMemorySqlClientLayer({ filename: ":memory:" })));
    it.layer(layer, { timeout: "30 seconds" })("invalid writes and stored payloads", (it) => {
      it.effect("rejects invalid boundary events and wraps unreadable payloads", () =>
        Effect.gen(function* () {
          const observations = yield* ObservationLog;
          const sql = yield* SqlClient.SqlClient;
          const invalid = event("read", "invalid-boundary");
          Reflect.set(invalid, "kind", "rank");
          const actual13 = yield* observations.observe(invalid).pipe(Effect.result);
          assertFailure(
            Result.mapError(actual13, (error) => error._tag),
            "ObservationError"
          );
          yield* observations.observe(event("read", "valid-stored"));
          yield* sql`UPDATE agent_memory_observations SET payload=X'00' WHERE primary_key=${nodeId}`;
          const lineageCount12 = yield* observations.distinctLineageCount(nodeId).pipe(Effect.result);
          assertFailure(
            Result.mapError(lineageCount12, (error) => error._tag),
            "ObservationError"
          );
        })
      );
    });
    it.effect("wraps journal initialization failure on a readonly database", () =>
      Effect.gen(function* () {
        const root = yield* tempDirectory("beep-observation-readonly-");
        const filename = `${root}/readonly.sqlite`;
        yield* Effect.scoped(
          Effect.gen(function* () {
            const context = yield* Layer.build(makeMemorySqlClientLayer({ filename }));
            const sql = Context.get(context, SqlClient.SqlClient);
            yield* sql`CREATE TABLE original_data (id INTEGER)`;
          })
        );
        const layer = ObservationLogLayer.pipe(Layer.provide(makeMemorySqlClientLayer({ filename, readonly: true })));
        const actual11 = yield* Layer.build(layer).pipe(Effect.result);
        assertFailure(
          Result.mapError(actual11, (error) => error._tag),
          "ObservationError"
        );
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
        if (visited.includes(file)) {
          return;
        }
        expect(file).not.toMatch(/(?:ObservationLog|ObservationCount)/);
        visited.push(file);
        const source = yield* fs.readFileString(`${root}${file}`);
        expect(source).not.toMatch(/\.\s*(?:distinctLineageCount|lineageCount)\s*\(/);
        for (const match of Str.matchAll(source, /from\s+["'](\.[^"']+)["']/g)) {
          const dependency = match[1];
          if (dependency !== undefined) {
            yield* visit(path.normalize(path.join(path.dirname(file), dependency)));
          }
        }
      });
      for (const entry of [
        "Admission.layer.ts",
        "Recall.service.ts",
        "Reranker.service.ts",
        "MemoryIndexes.service.ts",
      ]) {
        yield* visit(entry);
      }
      expect(visited.length).toBeGreaterThan(12);
    })
  );
});
