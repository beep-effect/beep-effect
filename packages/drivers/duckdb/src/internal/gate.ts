/**
 * Per-connection native-operation lock with settle-aware cancellation.
 *
 * A DuckDB native connection runs one operation at a time, and
 * `connection.interrupt()` cancels whatever is running on the connection at
 * that moment. The gate serializes native calls behind a one-permit lock and,
 * when a caller is interrupted, keeps that lock until the interrupted native
 * promise has settled, so an interrupt can never land on the next queued
 * operation.
 *
 * @packageDocumentation
 * @internal
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import * as MutableRef from "effect/MutableRef";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";
import { ConnectionError, SqlError } from "effect/sql/SqlError";
import { toSqlError } from "./classify.ts";
import { ignoreNative } from "./native.ts";

type InterruptibleNative = {
  readonly interrupt?: (() => void) | undefined;
};

const closedGateError = (operation: string): SqlError =>
  SqlError.make({
    reason: ConnectionError.make({
      cause: "closed",
      message: "DuckDB connection is closed: its layer scope has ended",
      operation,
    }),
  });

/**
 * Serializes native operations on one DuckDB connection and cancels them
 * without releasing the connection before the native call settles.
 *
 * **Details**
 *
 * `run` takes the op lock for one native call. On interruption the canceller
 * calls the connection's `interrupt()` once (ignoring failures and fakes
 * without `interrupt`) and then waits for the native promise to settle.
 * `close` runs its teardown under the lock and then marks the gate closed:
 * every later native call fails with a `ConnectionError` without touching the
 * connection, so a statement queued behind teardown can never start on a
 * connection that is about to be closed.
 *
 * **Gotchas**
 *
 * Never call `run` inside the teardown of the same gate: the lock has one
 * permit and is not re-entrant.
 *
 * **Example** (Running one native call under the op lock)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { NativeGate } from "./gate.ts"
 *
 * const gate = new NativeGate({ interrupt: () => undefined })
 * const program = gate.run("execute", () => Promise.resolve(42))
 * const value = Effect.runPromise(program) // resolves to 42
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export class NativeGate {
  /**
   * Runs one native call under the op lock.
   *
   * @since 0.0.0
   */
  readonly run: <A>(operation: string, f: () => Promise<A>) => Effect.Effect<A, SqlError>;

  /**
   * Runs a teardown effect under the op lock, then closes the gate so later
   * native calls fail with `ConnectionError`.
   *
   * @since 0.0.0
   */
  readonly close: <A, E, R>(teardown: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;

  constructor(native: InterruptibleNative) {
    const lock = Semaphore.makeUnsafe(1);
    const closed = MutableRef.make(false);

    this.close = <A, E, R>(teardown: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      lock.withPermit(teardown.pipe(Effect.ensuring(Effect.sync(() => MutableRef.set(closed, true)))));

    const runUnlocked = <A>(operation: string, f: () => Promise<A>): Effect.Effect<A, SqlError> =>
      Effect.callback<A, SqlError>((resume) => {
        if (MutableRef.get(closed)) {
          resume(Effect.fail(closedGateError(operation)));
          return;
        }
        let settled = false;
        let cancelled = false;
        const started = Result.try(f);
        if (Result.isFailure(started)) {
          resume(Effect.fail(toSqlError(started.failure, operation)));
          return;
        }
        const done = started.success.then(
          (a) => {
            settled = true;
            if (!cancelled) {
              resume(Effect.succeed(a));
            }
          },
          (cause: unknown) => {
            settled = true;
            if (!cancelled) {
              resume(Effect.fail(toSqlError(cause, operation)));
            }
          }
        );
        return Effect.suspend(() => {
          cancelled = true;
          if (!settled) {
            ignoreNative(() => native.interrupt?.());
          }
          return Effect.promise(() => done);
        });
      });

    this.run = <A>(operation: string, f: () => Promise<A>): Effect.Effect<A, SqlError> =>
      lock.withPermit(runUnlocked(operation, f));
  }
}
