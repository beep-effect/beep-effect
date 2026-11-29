import "./shared/DuckDbRunnerStorageSharedTest.ts";
import "./shared/DuckDbRunnerStorageIntegrationTest.ts";
import { DuckDbTestLayer } from "@beep/duckdb";
import * as DuckDbRunnerStorage from "@beep/duckdb/DuckDbRunnerStorage";
import { it } from "@beep/test-runner";
import { assert } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as RunnerAddress from "effect/cluster/RunnerAddress";
import * as RunnerStorage from "effect/cluster/RunnerStorage";
import * as ShardId from "effect/cluster/ShardId";
import * as ShardingConfig from "effect/cluster/ShardingConfig";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

const splitOptions = { prefix: "split" };
it.layer(
  DuckDbRunnerStorage.layerStorage(splitOptions).pipe(
    Layer.provide(DuckDbRunnerStorage.layerMigrations(splitOptions)),
    Layer.provideMerge(DuckDbTestLayer),
    Layer.provide(ShardingConfig.layer())
  ),
  { timeout: "30 seconds" }
)("DuckDB runner split layers", (it) => {
  it.effect("refreshes no shards as a heartbeat", () =>
    Effect.gen(function* () {
      const storage = yield* RunnerStorage.RunnerStorage;
      const refresh1 = yield* storage.refresh(RunnerAddress.make("localhost", 1234), []);
      assert.deepStrictEqual(refresh1, []);
    })
  );
});

const deadlineOptions = { prefix: "deadline" };
it.layer(
  DuckDbRunnerStorage.layerStorage(deadlineOptions).pipe(
    Layer.provide(DuckDbRunnerStorage.layerMigrations(deadlineOptions)),
    Layer.provideMerge(DuckDbTestLayer),
    Layer.provide(ShardingConfig.layer({ shardLockRefreshInterval: "50 millis", shardLockExpiration: "300 millis" }))
  ),
  { timeout: "30 seconds" }
)("DuckDB runner operation deadline", (it) => {
  it.effect("fails a heartbeat that cannot reach the writer before its deadline", () =>
    TestClock.withLive(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const storage = yield* RunnerStorage.RunnerStorage;
        const writerHeld = yield* Deferred.make<void>();
        const releaseWriter = yield* Deferred.make<void>();
        const holder = yield* sql
          .withTransaction(Deferred.succeed(writerHeld, void 0).pipe(Effect.andThen(Deferred.await(releaseWriter))))
          .pipe(Effect.forkChild);
        yield* Deferred.await(writerHeld);
        const exit = yield* Effect.exit(storage.refresh(RunnerAddress.make("localhost", 4321), []));
        assertTrue(
          exit.pipe(Exit.isFailure),
          "the single writer serializes statements, so the held transaction makes the heartbeat miss its deadline"
        );
        yield* Deferred.succeed(releaseWriter, void 0);
        yield* Fiber.join(holder);
        const heartbeatOnceTheWriterIsFree = storage
          .refresh(RunnerAddress.make("localhost", 4321), [])
          .pipe(Effect.retry(Schedule.recurs(40)));
        const refresh2 = yield* heartbeatOnceTheWriterIsFree;
        assert.deepStrictEqual(refresh2, []);
      })
    )
  );
});

const zoneOptions = { prefix: "zone" };
it.layer(
  DuckDbRunnerStorage.layerStorage(zoneOptions).pipe(
    Layer.provide(DuckDbRunnerStorage.layerMigrations(zoneOptions)),
    Layer.provideMerge(DuckDbTestLayer),
    Layer.provide(ShardingConfig.layer())
  ),
  { timeout: "30 seconds" }
)("DuckDB runner lease time zones", (it) => {
  it.effect("keeps a lease across a session TimeZone change", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const storage = yield* RunnerStorage.RunnerStorage;
      const owner = RunnerAddress.make("localhost", 5001);
      const rival = RunnerAddress.make("localhost", 5002);
      const shard = ShardId.make("default", 1);
      yield* sql`SET TimeZone = 'UTC'`;
      const acquire3 = yield* storage.acquire(owner, [shard]);
      assert.deepStrictEqual(acquire3, [shard]);
      yield* sql`SET TimeZone = 'Pacific/Kiritimati'`;
      const acquire4 = yield* storage.acquire(rival, [shard]);
      assert.deepStrictEqual(
        acquire4,
        [],
        "lease timestamps are instants; a zone-less TIMESTAMP would read 14 hours old under UTC+14"
      );
      const refresh5 = yield* storage.refresh(owner, [shard]);
      assert.deepStrictEqual(refresh5, [shard]);
      yield* sql`SET TimeZone = 'UTC'`;
    })
  );
});
