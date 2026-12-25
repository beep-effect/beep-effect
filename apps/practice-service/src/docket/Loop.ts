/**
 * The docket loop of `serve`, from its settings to its last cycle.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DocketIntakeError } from "@beep/law-practice-use-cases/DocketIntake";
import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import { runWith } from "../Run.ts";
import { DocketIntakeAppConfigFromEnv, DocketStateDirectoryFromEnv } from "./Config.ts";
import { docketLoopLabel, pollOnSchedule, startOf } from "./Cycle.ts";
import { DocketQuestionPublisherLive } from "./Questions.ts";
import { DocketLoopMonitor, makeDocketLoopMonitorLayer, watchDocketLoop } from "./Status.ts";
import type { ReviewItemStore } from "@beep/law-practice-use-cases/ReviewItemStore";
import type * as Context from "effect/Context";
import type * as DateTime from "effect/DateTime";
import type { PracticeServiceWiring } from "../Wiring.ts";

const labelOfCause = (cause: Cause.Cause<unknown>): string =>
  O.match(Cause.findErrorOption(cause), { onNone: () => "defect", onSome: docketLoopLabel });

const isIntakeError = S.is(DocketIntakeError);

const isHeldByAnotherProcess = (error: unknown) => isIntakeError(error) && error.cause === "state-locked";

const isOutage = (error: unknown) => isIntakeError(error) && error.stage !== "store";

const isRetried = (error: unknown) => isHeldByAnotherProcess(error) || isOutage(error);

const reportRetry = Effect.fnUntraced(function* (error: unknown) {
  if (isHeldByAnotherProcess(error)) {
    yield* Effect.logWarning("docket intake waits: another process holds the state directory");
  }
  if (isOutage(error)) {
    const monitor = yield* DocketLoopMonitor;
    const label = docketLoopLabel(error);
    const { consecutiveFailures } = yield* monitor.failed(label);
    yield* Effect.logError("docket intake could not start and is tried again", { consecutiveFailures, label });
  }
});

/**
 * Poll the docket mailbox until the loop has to stop, and fail with the
 * reason.
 *
 * **Details**
 *
 * The state directory is read on its own first, so a missing credential is
 * still recorded in the status file as a stopped loop, unless another process
 * holds that directory: then the file stays that process's. The six-hour watch
 * runs in the caller's scope and goes on after the loop has stopped. The
 * questions go to `reviewStores`, the same instance the hub serves from; a
 * missing review hub directory stops the loop.
 *
 * Building the pipeline already reads from the mailbox. When that fails, the failure
 * goes to the status file and the whole start is tried again after the
 * interval, with the same start time. When another process holds the state
 * directory, only a warning is logged before the next try, and the status file
 * stays the other process's. A wrong setting, a store that cannot be read and
 * a refused model key stop the loop.
 *
 * **Example** (Reference the loop)
 *
 * ```ts
 * import { docketLoop } from "@/docket/Loop"
 *
 * console.log(docketLoop.length) // 1
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const docketLoop = Effect.fn("DocketIntakeApp.loop")(function* <E1, R1, E2, R2>(options: {
  readonly intake: PracticeServiceWiring<E1, R1, never, never, never, never, never, never>["intake"];
  readonly intervalMinutes: number;
  readonly reviewStores: Effect.Effect<Context.Context<ReviewItemStore>, E2, R2>;
  readonly since: O.Option<DateTime.Utc>;
}) {
  const directory = yield* Effect.option(DocketStateDirectoryFromEnv);
  const monitorContext = yield* directory.pipe(makeDocketLoopMonitorLayer, Layer.build);

  const poll = Effect.gen(function* () {
    const config = yield* DocketIntakeAppConfigFromEnv;
    const stores = yield* options.reviewStores;
    const startAt = yield* startOf({ config, since: options.since });
    const publisher = DocketQuestionPublisherLive.pipe(Layer.provide(Layer.succeedContext(stores)));
    const everyInterval = Schedule.spaced(Duration.minutes(options.intervalMinutes));
    // decision: docket-outage-never-stops-the-loop
    yield* runWith(
      pollOnSchedule({ config, schedule: everyInterval, startAt }),
      Layer.merge(options.intake({ config, initialSince: startAt }), publisher)
    ).pipe(Effect.tapError(reportRetry), Effect.retry({ schedule: everyInterval, while: isRetried }));
  }).pipe(
    Effect.tapCause((cause) => Effect.flatMap(DocketLoopMonitor, (monitor) => monitor.stopped(labelOfCause(cause))))
  );

  yield* watchDocketLoop.pipe(Effect.provide(monitorContext), Effect.forkScoped);
  yield* poll.pipe(Effect.provide(monitorContext));
});
