import { DuckDbTestLayer } from "@beep/duckdb";
import * as DuckDbPersistence from "@beep/duckdb/DuckDbPersistence";
import { it } from "@beep/test-runner";
import { assert } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Persistence from "effect/persistence/Persistence";
import * as S from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as TestClock from "effect/testing/TestClock";
import { suite } from "./shared/DuckDbPersistenceSharedTest.ts";

suite("duckdb table-per-store", DuckDbPersistence.layerBackingSqlMultiTable, {
  injectionProbe: `') UNION SELECT id, value FROM effect_persistence_sqli_victim WHERE ('1'='1`,
});
suite("duckdb shared-table", DuckDbPersistence.layerBackingSql, {
  injectionProbe: `') OR store_id='sqli_victim' AND ('1'='1`,
});
for (const [name, backing, table] of [
  ["shared", DuckDbPersistence.layerBackingSql, "effect_persistence"],
  ["multi", DuckDbPersistence.layerBackingSqlMultiTable, "effect_persistence_widths"],
] as const) {
  it.layer(backing.pipe(Layer.provideMerge(Layer.fresh(DuckDbTestLayer))), { timeout: "30 seconds" })(
    `DuckDB persistence ${name} widths`,
    (it) => {
      it.effect("round-trips epoch-millis TTL and values beyond INT32", () =>
        Effect.gen(function* () {
          yield* TestClock.setTime(1793151157372);
          const persistence = yield* Persistence.BackingPersistence;
          const store = yield* persistence.make("widths");
          yield* store.set("snowflake", { id: 4294967296 }, Duration.seconds(10));
          const got = yield* store.get("snowflake");
          assert.deepStrictEqual(got, { id: 4294967296 });
          const sql = yield* SqlClient.SqlClient;
          const row = yield* SqlSchema.findOne({
            Request: S.Void,
            Result: S.Struct({ expires: S.Finite }),
            execute: () => sql`SELECT expires FROM ${sql(table)} WHERE id = 'snowflake'`,
          })();
          assert.strictEqual(row.expires, 1793151167372);
          yield* TestClock.adjust("10 seconds");
          const got1 = yield* store.get("snowflake");
          assert.strictEqual(got1, undefined);
        })
      );
    }
  );
}

import * as A from "effect/Array";
import * as Schedule from "effect/Schedule";

const CountRow = S.Struct({ count: S.Finite });

it.layer(Layer.fresh(DuckDbTestLayer), { timeout: "30 seconds" })("DuckDB persistence cleanup", (it) => {
  it.effect("cleans more than two batches and preserves live rows", () =>
    Effect.gen(function* () {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms();
      yield* sql`CREATE TABLE effect_persistence (
   store_id TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, expires BIGINT, PRIMARY KEY (store_id,id)
  )`;
      yield* sql`INSERT INTO effect_persistence ${sql.insert(A.makeBy(2100, (i) => ({ store_id: "expired", id: `${i}`, value: "{}", expires: 1 })))}`;
      yield* sql`INSERT INTO effect_persistence (store_id,id,value,expires) VALUES ('live','forever','{}',NULL),('live','future','{}',9000000000000)`;
      yield* Layer.build(DuckDbPersistence.layerBackingSql).pipe(TestClock.withLive);
      const count = SqlSchema.findOne({
        Request: S.Void,
        Result: CountRow,
        execute: () => sql`SELECT COUNT(*) AS count FROM effect_persistence WHERE store_id = 'expired'`,
      })().pipe(Effect.map((row) => row.count));
      const expired = yield* TestClock.withLive(
        count.pipe(
          Effect.repeat({ while: (count) => count !== 0, schedule: Schedule.spaced("10 millis") }),
          Effect.timeout("10 seconds")
        )
      );
      assert.strictEqual(expired, 0);
      const live = yield* SqlSchema.findOne({
        Request: S.Void,
        Result: CountRow,
        execute: () => sql`SELECT COUNT(*) AS count FROM effect_persistence WHERE store_id = 'live'`,
      })();
      assert.strictEqual(live.count, 2);
    })
  );
});

it.layer(Layer.fresh(DuckDbTestLayer), { timeout: "30 seconds" })("DuckDB persistence failures", (it) => {
  it.effect(
    "skips malformed rows in getMany, reports failures after the table is gone and only logs the failed expiry sweep",
    () =>
      Effect.gen(function* () {
        const backingOnTestClock = yield* Layer.build(DuckDbPersistence.layerBackingSql);
        const store = yield* Context.get(backingOnTestClock, Persistence.BackingPersistence).make("failures");
        yield* store.setMany([
          ["good", { ok: true }, undefined],
          ["bad", { ok: false }, undefined],
        ]);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE effect_persistence SET value = 'not json' WHERE id = 'bad'`;
        const gotMany = yield* store.getMany(["good", "bad"]);
        assert.deepStrictEqual(gotMany, [{ ok: true }, undefined]);
        yield* sql`DROP TABLE effect_persistence`;
        const error = yield* Effect.flip(store.clear);
        assert.strictEqual(error.message, "Failed to clear backing store");
        yield* TestClock.adjust("5 minutes");
        yield* TestClock.withLive(Effect.sleep("100 millis"));
      })
  );
});
