import { DuckDbTestLayer } from "@beep/duckdb";
import * as DuckDbPersistedQueue from "@beep/duckdb/DuckDbPersistedQueue";
import { it } from "@beep/test-runner";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PersistedQueue from "effect/persistence/PersistedQueue";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as TestClock from "effect/testing/TestClock";
import { suiteWith as sqlContract } from "./shared/PersistedQueueSqlTest.ts";
import { suiteWith as contract } from "./shared/PersistedQueueTest.ts";

it.layer(Layer.mergeAll(DuckDbTestLayer, NodeCrypto.layer), { timeout: "30 seconds" })((testApi) => {
  contract(
    "duckdb",
    DuckDbPersistedQueue.layerStoreSql({ pollInterval: "10 millis" }).pipe(Layer.provide(NodeCrypto.layer)),
    testApi,
    { timeout: "90 seconds" }
  );
  sqlContract(testApi);
  testApi.effect("reports offer and cleanup failures as PersistedQueueError", () =>
    Effect.gen(function* () {
      const store = yield* DuckDbPersistedQueue.makeStoreSql({ tableName: "effect_queue_failures" });
      const offer = { name: "failures", id: "1", isCustomId: true };
      const unencodable = yield* Effect.flip(store.offer({ ...offer, element: { n: BigInt(1) } }));
      assert.strictEqual(unencodable.message, "Failed to offer element to persisted queue");
      const sql = yield* SqlClient.SqlClient;
      yield* sql`DROP TABLE effect_queue_failures`;
      const cleanup = yield* Effect.flip(
        store.cleanup({ timeToLive: Duration.seconds(1), failedTimeToLive: Duration.seconds(1) })
      );
      assert.strictEqual(cleanup.message, "Failed to clean up persisted queue");
    })
  );
  testApi.effect("dead-letters a stored element that no longer parses and takes the next one", () =>
    Effect.gen(function* () {
      const store = yield* DuckDbPersistedQueue.makeStoreSql({
        tableName: "effect_queue_corrupt",
        pollInterval: "10 millis",
      });
      const sql = yield* SqlClient.SqlClient;
      yield* store.offer({ name: "corrupt", id: "bad", isCustomId: true, element: { n: 1 } });
      yield* store.offer({ name: "corrupt", id: "good", isCustomId: true, element: { n: 2 } });
      yield* sql`UPDATE effect_queue_corrupt SET element = '{not json' WHERE id = 'bad'`;
      const takeScope = yield* Scope.make();
      const taken = yield* store
        .take({ name: "corrupt", maxAttempts: 3, retryDelay: () => Effect.succeed(Duration.zero) })
        .pipe(Scope.provide(takeScope), TestClock.withLive);
      yield* Scope.close(takeScope, Exit.void);
      assert.strictEqual(
        taken.id,
        "good",
        "closing the take scope with success completes the good element after the bad one is dead-lettered"
      );
      const rows = yield* sql`SELECT state FROM effect_queue_corrupt WHERE id = 'bad'`;
      assert.deepStrictEqual(rows, [{ state: "failed" }]);
    })
  );
  testApi.effect("keeps a take interruptible after dead-lettering the only stored element", () =>
    TestClock.withLive(
      Effect.gen(function* () {
        const store = yield* DuckDbPersistedQueue.makeStoreSql({
          tableName: "effect_queue_corrupt_only",
          pollInterval: "10 millis",
        });
        const sql = yield* SqlClient.SqlClient;
        yield* store.offer({ name: "corrupt-only", id: "bad", isCustomId: true, element: { n: 1 } });
        yield* sql`UPDATE effect_queue_corrupt_only SET element = '{not json' WHERE id = 'bad'`;
        const takeScope = yield* Scope.make();
        const taker = yield* store
          .take({ name: "corrupt-only", maxAttempts: 3, retryDelay: () => Effect.succeed(Duration.zero) })
          .pipe(Scope.provide(takeScope), Effect.forkChild);
        const deadLettered = SqlSchema.findAll({
          Request: S.Void,
          Result: S.Struct({ state: S.String }),
          execute: () => sql`SELECT state FROM effect_queue_corrupt_only WHERE id = 'bad'`,
        })();
        yield* deadLettered.pipe(
          Effect.filterOrFail((rows) => rows[0]?.state === "failed"),
          Effect.retry(Schedule.spaced("10 millis"))
        );
        const interrupted = yield* Fiber.interrupt(taker).pipe(Effect.timeoutOption("2 seconds"));
        assertTrue(
          interrupted.pipe(Option.isSome),
          "the take now waits for a new element; interrupting it completes rather than hangs"
        );
        yield* Scope.close(takeScope, Exit.void);
      })
    )
  );
  testApi.effect("serves a table migrated by layerMigrationsSql through layerStorageSql and shares its history", () =>
    Effect.gen(function* () {
      const options = { tableName: "effect_queue_split" };
      yield* Layer.build(DuckDbPersistedQueue.layerMigrationsSql(options));
      const services = yield* Layer.build(
        PersistedQueue.layer.pipe(
          Layer.provide(DuckDbPersistedQueue.layerStorageSql({ ...options, pollInterval: "10 millis" }))
        )
      );
      const queue = yield* Context.get(services, PersistedQueue.PersistedQueueFactory).make({
        name: "split",
        schema: S.String,
      });
      yield* queue.offer("job");
      const taken = yield* queue.take(Effect.succeed);
      assert.strictEqual(taken, "job");

      yield* DuckDbPersistedQueue.makeStoreSql(options);
      const sql = yield* SqlClient.SqlClient;
      const history = yield* sql`SELECT migration_id FROM effect_queue_split_migrations`;
      assert.deepStrictEqual(
        history,
        [{ migration_id: 1 }],
        "makeStoreSql reads the history layerMigrationsSql wrote and applies nothing twice"
      );
    }).pipe(TestClock.withLive)
  );
  testApi.effect("fails an offer to a store whose table was never migrated with PersistedQueueError", () =>
    Effect.gen(function* () {
      const store = yield* DuckDbPersistedQueue.makeStorageSql({ tableName: "effect_queue_unmigrated" });
      const error = yield* Effect.flip(store.offer({ name: "unmigrated", id: "1", isCustomId: true, element: "job" }));
      assert.strictEqual(error.message, "Failed to offer element to persisted queue");
    })
  );
});
