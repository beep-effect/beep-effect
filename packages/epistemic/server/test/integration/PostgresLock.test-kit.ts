import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as TestClock from "effect/testing/TestClock";
import type * as SqlClient from "effect/sql/SqlClient";

const LockWaiterCountRow = S.Struct({ count: S.Finite });

/**
 * Waits for both identified PostgreSQL writers to block before a lock is released.
 *
 * **Details**
 * The caller retains the blocker transaction throughout this observation.
 * Polling refreshes its statistics snapshot and uses database time, with bounded
 * attempts and a live watchdog. This helper does not retry either writer.
 *
 * **Example** (Observe two writer connections)
 *
 * ```ts
 * import type * as SqlClient from "effect/sql/SqlClient"
 * import { expectBothWritersWaiting } from "./PostgresLock.test-kit.ts"
 *
 * const observe = (sql: SqlClient.SqlClient, firstPid: number, secondPid: number) =>
 *   expectBothWritersWaiting(sql, firstPid, secondPid)
 * ```
 *
 * @category Testing
 * @since 0.0.0
 */
export const expectBothWritersWaiting = Effect.fn("PostgresLock.expectBothWritersWaiting")(
  function* (sql: SqlClient.SqlClient, firstPid: number, secondPid: number) {
    const lockWaiterCounts = SqlSchema.findAll({
      Request: S.Void,
      Result: LockWaiterCountRow,
      execute: () => sql`
        SELECT COUNT(*)::int AS count
        FROM pg_stat_activity
        WHERE pid IN (${firstPid}, ${secondPid})
          AND wait_event_type = 'Lock'
      `,
    });
    let waiters: ReadonlyArray<typeof LockWaiterCountRow.Type> = [];
    for (let poll = 0; poll < 250; poll++) {
      yield* sql`SELECT pg_stat_clear_snapshot()`;
      waiters = yield* lockWaiterCounts();
      if (A.some(waiters, (row) => row.count === 2)) break;
      yield* sql`SELECT pg_sleep(0.01)`;
    }
    expect(A.map(waiters, (row) => row.count)).toEqual([2]);
  },
  Effect.timeout("10 seconds"),
  TestClock.withLive
);
