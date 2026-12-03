/**
 * Vendored from Effect, tag effect@4.2.0, packages/effect/test/persistence/PersistedQueueSqlTest.ts.
 * MIT License, Copyright (c) Effectful Technologies Inc. Adaptations carry // beep: markers.
 */
// beep: The DuckDB queue uses Effect Crypto for claim UUIDs.

// beep: DuckDB store replaces upstream SQL constructor; remaining contract is unchanged.
import * as DuckDbPersistedQueue from "@beep/duckdb/DuckDbPersistedQueue";
import { assert } from "@effect/vitest";
import * as A from "effect/Array";
// beep: Effect public leaf imports replace upstream barrels.
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as P from "effect/Predicate";
// beep: Effect public leaf imports replace upstream barrels.
import * as PersistedQueue from "effect/persistence/PersistedQueue";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
// beep: Effect public leaf imports replace upstream barrels.
import * as SqlClient from "effect/sql/SqlClient";
// beep: Effect public leaf imports replace upstream barrels.
import * as TestClock from "effect/testing/TestClock";
import type { Vitest } from "@effect/vitest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as Duration from "effect/Duration";

const makeQueue = Effect.fnUntraced(function* (
  tableName: string,
  {
    lockExpiration,
    lockRefreshInterval,
    pollInterval = "10 millis",
    retrySchedule,
  }: {
    readonly pollInterval?: Duration.Input;
    readonly lockRefreshInterval?: Duration.Input;
    readonly lockExpiration?: Duration.Input;
    // beep: `unknown` output replaces upstream's `any`; the queue only feeds attempt numbers in.
    readonly retrySchedule?: Schedule.Schedule<unknown, number>;
  } = {}
) {
  const store = yield* DuckDbPersistedQueue.makeStoreSql({
    tableName,
    pollInterval,
    lockRefreshInterval,
    lockExpiration,
  });
  const factory = yield* PersistedQueue.makeFactory.pipe(
    Effect.provideService(PersistedQueue.PersistedQueueStore, store)
  );
  return yield* factory.make({ name: tableName, schema: Schema.String, retrySchedule });
});

const awaitMidSecond = Effect.gen(function* () {
  while (true) {
    const millis = (yield* Clock.currentTimeMillis) % 1000;
    if (millis >= 500 && millis < 600) return;
    yield* Effect.sleep(10);
  }
});

const databaseClockLagMillis = 100;

// beep: no `concurrentClaims` option: it exists for SQL Server catalog deadlocks, and DuckDB claims run concurrently.
export const suiteWith = (testApi: Vitest.MethodsNonLive<SqlClient.SqlClient | SecureRandom.SecureRandom>) => {
  testApi.layer(Layer.empty, { concurrent: false, timeout: "90 seconds" })("PersistedQueue SQL delays", (it) => {
    it.effect(
      "another store reclaims an unrefreshed claim once the configured lockExpiration lapses",
      () =>
        Effect.gen(function* () {
          const tableName = "effect_queue_lock_expiration";
          const options = { lockExpiration: "1 second", lockRefreshInterval: "1 hour" } as const;
          const holder = yield* makeQueue(tableName, options);
          const reclaimer = yield* makeQueue(tableName, options);
          yield* holder.offer("job", { id: "job-1" });

          const taken = Latch.makeUnsafe();
          yield* holder.take(() => Effect.andThen(taken.open, Effect.never)).pipe(Effect.forkScoped);
          yield* taken.await.pipe(Effect.timeout("5 seconds"));

          const reclaimed = yield* reclaimer
            .take((value, metadata) => Effect.succeed({ value, ...metadata }))
            .pipe(Effect.timeout("10 seconds"));
          assert.deepStrictEqual(reclaimed, { value: "job", id: "job-1", attempts: 2 });
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );

    it.effect(
      "never delivers a delayed offer early at a second boundary",
      () =>
        Effect.gen(function* () {
          const queue = yield* makeQueue("effect_queue_delay_boundary");
          yield* awaitMidSecond;

          const offeredAt = yield* Clock.currentTimeMillis;
          yield* queue.offer("delayed", { delay: "1 second" });
          yield* queue.take(Effect.succeed);

          assert.isAtLeast(
            (yield* Clock.currentTimeMillis) - offeredAt,
            1000 - databaseClockLagMillis,
            "offered mid-second so a slow write lands in that second; 100ms lag against the process clock allows coarse database ticks (SQL Server SYSDATETIME), far below half-second or multi-second errors"
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );

    it.effect(
      "never retries a failed job early at a second boundary",
      () =>
        Effect.gen(function* () {
          const queue = yield* makeQueue("effect_queue_retry_boundary", { retrySchedule: Schedule.spaced("1 second") });
          yield* queue.offer("job");

          const failedAt = yield* queue
            .take(() => awaitMidSecond.pipe(Effect.andThen(Clock.currentTimeMillis), Effect.flatMap(Effect.fail)))
            .pipe(Effect.catchIf(P.isNumber, Effect.succeed));
          const retriedAt = yield* queue.take(() => Clock.currentTimeMillis);

          assert.isAtLeast(
            retriedAt - failedAt,
            1000 - databaseClockLagMillis,
            "both handlers are timed mid-second, leaving out the acknowledgement writes"
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );

    it.effect(
      "measures the delay from an offer made inside a transaction",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const queue = yield* makeQueue("effect_queue_delay_transaction");

          const offeredAt = yield* Effect.gen(function* () {
            yield* Effect.sleep("2 seconds");
            const offeredAt = yield* Clock.currentTimeMillis;
            yield* queue.offer("delayed", { delay: "3 seconds" });
            return offeredAt;
          }).pipe(sql.withTransaction);
          yield* queue.take(Effect.succeed);

          assert.isAtLeast(
            (yield* Clock.currentTimeMillis) - offeredAt,
            3000 - databaseClockLagMillis,
            "the delay counts from the offer, not the transaction start; serial, so it holds up no other test's offer"
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );

    it.effect(
      "wakes a waiting taker once an offer made inside a transaction commits",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const queue = yield* makeQueue("effect_queue_commit_wake", { pollInterval: "1 hour" });
          const taken = yield* queue.take(Effect.succeed).pipe(Effect.forkScoped);

          yield* queue.offer("committed").pipe(Effect.andThen(Effect.sleep("500 millis")), sql.withTransaction);

          const value = yield* Fiber.join(taken).pipe(Effect.timeoutOption("5 seconds"));
          assert.deepStrictEqual(
            value,
            Option.some("committed"),
            "the 1 hour poll never fires and a pre-commit wake-up finds nothing, so the post-commit wake-up delivers"
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );
  });

  testApi.layer(Layer.empty, { concurrent: false, timeout: "90 seconds" })("PersistedQueue SQL offers", (it) => {
    it.effect(
      "untilExecuted offers of the same new id from concurrent transactions succeed",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const queue = yield* makeQueue("effect_queue_until_executed_transactions");

          // beep: Effect.forEach replaces the upstream for loop.
          yield* Effect.forEach(
            A.range(0, 9),
            (round) =>
              Effect.all(
                A.map([1, 2], (n) =>
                  queue
                    .offer(`offer-${n}`, { id: `job-${round}`, deduplicate: "untilExecuted" })
                    .pipe(sql.withTransaction)
                ),
                { concurrency: "unbounded", discard: true }
              ),
            { concurrency: 1 }
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );

    it.effect(
      "an untilExecuted re-offer is atomic with concurrent default offers",
      () =>
        Effect.gen(function* () {
          const queue = yield* makeQueue("effect_queue_until_executed_mixed");
          const id = "mixed-id";
          yield* queue.offer("first", { id });
          yield* queue.take(Effect.succeed);

          const reoffer = yield* queue.offer("reoffer", { id, deduplicate: "untilExecuted" }).pipe(Effect.forkChild);
          while (reoffer.pollUnsafe() === undefined) {
            yield* queue.offer("retry", { id });
          }
          yield* Fiber.join(reoffer);

          const taken = yield* queue.take(Effect.succeed);
          assert.strictEqual(
            taken,
            "reoffer",
            "default offers see either the completed element or the re-offer, so none of them is stored"
          );
        }).pipe(TestClock.withLive),
      { timeout: 30000 }
    );
  });

  // beep: a per-test TestClock layer replaces upstream's per-test Effect.provide, which strictEffectProvide refuses.
  testApi.layer(TestClock.layer(), {
    concurrent: true,
    timeout: "90 seconds",
    buildPerTest: true,
  })("PersistedQueue SQL claims", (it) => {
    const makeOwnershipQueue = (tableName: string) =>
      makeQueue(tableName, { lockRefreshInterval: "100 millis", retrySchedule: Schedule.spaced(0) });

    for (const [settlement, sameStore] of [
      ["failure", true],
      ["failure", false],
      ["success", true],
    ] as const) {
      it.effect(
        `a stale ${settlement} preserves a newer claim from ${sameStore ? "the same" : "another"} store`,
        () =>
          Effect.gen(function* () {
            const sql = (yield* SqlClient.SqlClient).withoutTransforms();
            const tableName = `effect_queue_stale_${settlement}_${sameStore ? "same" : "other"}`;
            const table = sql(tableName);
            const stale = yield* makeOwnershipQueue(tableName);
            const queue = sameStore ? stale : yield* makeOwnershipQueue(tableName);
            const expireLock = sql`UPDATE ${table} SET acquired_at = '2000-01-01 00:00:00'`;
            const liveLocks = sql`SELECT id FROM ${table} WHERE acquired_at > '2000-01-01 00:00:00'`;
            yield* stale.offer("job", { id: "job-1" });

            const aTaken = Latch.makeUnsafe();
            const aRelease = Latch.makeUnsafe();
            const aFiber = yield* stale
              .take(() =>
                aTaken.open.pipe(
                  Effect.andThen(aRelease.await),
                  Effect.andThen(settlement === "failure" ? Effect.fail("boom") : Effect.void)
                )
              )
              .pipe(Effect.forkScoped);
            yield* aTaken.await.pipe(Effect.timeout("5 seconds"), TestClock.withLive);
            yield* expireLock;

            const bTaken = Latch.makeUnsafe();
            const replacement = yield* queue
              .take(() => Effect.andThen(bTaken.open, Effect.never))
              .pipe(Effect.forkScoped);
            yield* bTaken.await.pipe(Effect.timeout("5 seconds"), TestClock.withLive);

            yield* aRelease.open;
            yield* Fiber.await(aFiber);

            assert.strictEqual(
              (yield* liveLocks).length,
              1,
              "the stale settlement keeps the replacement's acquired_at; a cleared one would allow another take despite acquired_by"
            );

            yield* expireLock;
            let rounds = 0;
            while ((yield* liveLocks).length === 0) {
              assert.isBelow(
                rounds++,
                100,
                "the replacement's backdated lock was not refreshed, so its refresh is no longer registered"
              );
              yield* TestClock.adjust("100 millis");
              yield* Effect.sleep("50 millis").pipe(TestClock.withLive);
            }

            yield* Fiber.interrupt(replacement);
            const redelivered = yield* queue
              .take((value, metadata) => Effect.succeed({ value, ...metadata }))
              .pipe(Effect.timeout("5 seconds"), TestClock.withLive);
            assert.deepStrictEqual(
              redelivered,
              { value: "job", id: "job-1", attempts: 2 },
              "interrupting the replacement returns the job without consuming an attempt"
            );
          }),
        { timeout: 30000 }
      );
    }
  });
};
