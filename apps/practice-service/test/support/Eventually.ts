/**
 * Waits in real time, for work a test clock does not see: an HTTP server that
 * starts, or a request that is answered. The test's own timeout ends a wait
 * that never comes true.
 */
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as TestClock from "effect/testing/TestClock";

const LOOK_AGAIN = Duration.millis(5);

export const eventually = <E, R>(condition: Effect.Effect<boolean, E, R>) =>
  condition.pipe(
    Effect.tap(() => LOOK_AGAIN.pipe(Effect.sleep, TestClock.withLive)),
    Effect.repeat({ until: identity<boolean> })
  );

/** Waits until some fiber sleeps on the test clock until the given time, so an adjustment will wake it. */
export const asleepUntil = (epochMillis: number) =>
  eventually(
    TestClock.testClockWith((clock) =>
      Effect.sync(() => A.some(clock.stateUnsafe().sleeps, ([wakesAt]) => wakesAt === epochMillis))
    )
  );
