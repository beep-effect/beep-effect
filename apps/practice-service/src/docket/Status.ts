/**
 * Whether the docket loop runs: the status file it keeps, and the error line
 * for a loop that has not finished a cycle for six hours.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import { DocketFileStoreOptions, makeDocketFileStoreLayer } from "@beep/law-practice-server/DocketIntake";
import { LiteralKit } from "@beep/schema";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";

const $I = $PracticeServiceId.create("docket/Status");

const DocketLoopState = LiteralKit(["running", "stopped"]).pipe(
  $I.annoteSchema("DocketLoopState", {
    description: "A running docket loop polls again; a stopped one does not until the process starts again.",
  })
);

/**
 * **Example** (Describe a loop that has not failed)
 *
 * ```ts
 * import * as DateTime from "effect/DateTime"
 * import { DocketLoopStatus } from "@/docket/Status"
 *
 * const status = DocketLoopStatus.make({
 *   changedAt: DateTime.makeUnsafe("2030-01-09T10:00:00Z"),
 *   consecutiveFailures: 0,
 *   state: "running"
 * })
 * console.log(status.state) // "running"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocketLoopStatus extends S.Opaque<DocketLoopStatus, { readonly brand: unique symbol }>()(
  S.Struct({
    changedAt: S.DateTimeUtcFromString.annotateKey({ description: "When this status was last changed." }),
    consecutiveFailures: S.Natural.annotateKey({
      description: "Cycles, and tries to start, in a row that failed or left a message failing.",
    }),
    label: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Short label of the last failure since the last good cycle, or of the stop; never content.",
    }),
    lastSuccessAt: S.DateTimeUtcFromString.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ).annotateKey({ description: "When a cycle last succeeded, also before the last start; absent when none has." }),
    state: DocketLoopState.annotateKey({ description: "Whether the loop still polls." }),
  }).pipe(
    $I.annoteSchema("DocketLoopStatus", {
      description: "Status of the docket loop, without a message id, subject, address or path.",
    })
  )
) {}

type DocketLoopMonitorShape = {
  readonly failed: (label: string) => Effect.Effect<DocketLoopStatus>;
  readonly status: Effect.Effect<DocketLoopStatus>;
  readonly stopped: (label: string) => Effect.Effect<DocketLoopStatus>;
  readonly succeeded: Effect.Effect<DocketLoopStatus>;
};

/**
 * Records what happens to the docket loop. No member fails: a status that
 * cannot be written is logged and the loop goes on.
 *
 * **Example** (Reference the monitor service)
 *
 * ```ts
 * import { DocketLoopMonitor } from "@/docket/Status"
 *
 * console.log(DocketLoopMonitor.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class DocketLoopMonitor extends Context.Service<DocketLoopMonitor, DocketLoopMonitorShape>()(
  $I`DocketLoopMonitor`
) {}

const STATUS_FILE = "status.json";

const decodeStatus = S.decodeEffect(S.fromJsonString(DocketLoopStatus));
const encodeStatus = S.encodeEffect(S.fromJsonString(DocketLoopStatus));

const readLastSuccess = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const unreadable = (reason: string) =>
    Effect.logWarning("docket intake status file was unreadable and is replaced", { reason }).pipe(
      Effect.as(O.none<DateTime.Utc>())
    );
  return yield* fs.readFileString(path.join(directory, STATUS_FILE)).pipe(
    Effect.flatMap(decodeStatus),
    Effect.map((status) => status.lastSuccessAt),
    Effect.catchTags({
      PlatformError: ({ reason }) => (reason._tag === "NotFound" ? Effect.succeedNone : unreadable(reason._tag)),
      SchemaError: () => unreadable("not-a-status"),
    })
  );
});

type StatusWriter = (status: DocketLoopStatus) => Effect.Effect<void>;

const writeNothing: StatusWriter = () => Effect.void;

const makeStatusWriter = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(directory, STATUS_FILE);
  return Effect.fnUntraced(
    function* (status: DocketLoopStatus) {
      const contents = yield* Effect.orDie(encodeStatus(status));
      yield* fs.makeDirectory(directory, { mode: 0o700, recursive: true });
      const pid = yield* fs.readLink("/proc/self");
      const temporary = `${file}.${pid}.tmp`;
      yield* fs.writeFileString(temporary, contents, { mode: 0o600 });
      yield* fs.rename(temporary, file);
    },
    Effect.catchTag("PlatformError", ({ reason }) =>
      Effect.logWarning("docket intake status file was not written", { reason: reason._tag })
    )
  );
});

const makeStoppedStatusWriter = Effect.fnUntraced(function* (directory: string, write: StatusWriter) {
  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const lockedStore = makeDocketFileStoreLayer(DocketFileStoreOptions.make({ directory })).pipe(
    Layer.provide(Layer.succeedContext(services))
  );
  return Effect.fnUntraced(
    function* (status: DocketLoopStatus) {
      yield* Layer.build(lockedStore);
      yield* write(status);
    },
    Effect.scoped,
    (writing, status) =>
      writing.pipe(
        Effect.catchTag("DocketIntakeError", ({ cause }) =>
          cause === "state-locked"
            ? Effect.logWarning("docket intake status file is left to the process that holds the state directory")
            : write(status)
        )
      )
  );
});

/**
 * The monitor over `status.json` in the docket state directory.
 *
 * **Details**
 *
 * Building it writes nothing: the first write comes with the first result, so
 * a process that waits for the store's lock leaves the file of the process
 * that holds it alone. A stop is written under that lock: a process that stops
 * before it ever held the state directory, on a missing setting for example,
 * must not mark the running loop as stopped. The status is written to a
 * temporary file named after the process and then renamed, so a reader never
 * sees half of one. The time
 * of the last good cycle in an older file is kept over a restart. An older
 * file that cannot be read is logged and replaced. Without a directory the
 * status is kept in memory only, which still serves the six-hour line.
 *
 * **Example** (Make a monitor without a file)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as O from "effect/Option"
 * import { makeDocketLoopMonitorLayer } from "@/docket/Status"
 *
 * console.log(Layer.isLayer(makeDocketLoopMonitorLayer(O.none()))) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeDocketLoopMonitorLayer = (
  directory: O.Option<string>
): Layer.Layer<DocketLoopMonitor, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    DocketLoopMonitor,
    Effect.gen(function* () {
      const { lastSuccessAt, write, writeStopped } = yield* O.match(directory, {
        onNone: () =>
          Effect.succeed({
            lastSuccessAt: O.none<DateTime.Utc>(),
            write: writeNothing,
            writeStopped: writeNothing,
          }),
        onSome: Effect.fnUntraced(function* (stateDirectory) {
          const lastSuccessAt = yield* readLastSuccess(stateDirectory);
          const write = yield* makeStatusWriter(stateDirectory);
          const writeStopped = yield* makeStoppedStatusWriter(stateDirectory, write);
          return { lastSuccessAt, write, writeStopped };
        }),
      });
      const builtAt = yield* DateTime.now;
      const current = yield* Ref.make(
        DocketLoopStatus.make({ changedAt: builtAt, consecutiveFailures: 0, lastSuccessAt, state: "running" })
      );
      const change = Effect.fnUntraced(function* (
        writer: StatusWriter,
        next: (status: DocketLoopStatus, changedAt: DateTime.Utc) => DocketLoopStatus
      ) {
        const now = yield* DateTime.now;
        const status = yield* Ref.updateAndGet(current, (before) => next(before, now));
        yield* writer(status);
        return status;
      });
      return DocketLoopMonitor.of({
        failed: Effect.fnUntraced(function* (label) {
          return yield* change(write, (status, changedAt) =>
            DocketLoopStatus.make({
              ...status,
              changedAt,
              consecutiveFailures: status.consecutiveFailures + 1,
              label: O.some(label),
            })
          );
        }),
        status: Ref.get(current),
        stopped: Effect.fnUntraced(function* (label) {
          return yield* change(writeStopped, (status, changedAt) =>
            DocketLoopStatus.make({ ...status, changedAt, label: O.some(label), state: "stopped" })
          );
        }),
        succeeded: change(write, (_, changedAt) =>
          DocketLoopStatus.make({
            changedAt,
            consecutiveFailures: 0,
            lastSuccessAt: O.some(changedAt),
            state: "running",
          })
        ),
      });
    })
  );

const SILENCE_LIMIT = Duration.hours(6);
const LOOK_INTERVAL = Duration.minutes(1);

/**
 * Log one error line when six hours have passed without a good cycle.
 *
 * **Details**
 *
 * It never ends by itself. The six hours are counted from the last good
 * cycle, or from the start of the watch when there was none. One line is
 * logged per outage; a good cycle arms it again. It runs beside the loop, so
 * it also sees a loop that has stopped, one that cannot start, a cycle that
 * hangs and a message that keeps failing.
 *
 * **Example** (Reference the watch)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { watchDocketLoop } from "@/docket/Status"
 *
 * console.log(Effect.isEffect(watchDocketLoop)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const watchDocketLoop: Effect.Effect<never, never, DocketLoopMonitor> = Effect.gen(function* () {
  const monitor = yield* DocketLoopMonitor;
  const startedAt = yield* DateTime.now;
  const reported = yield* Ref.make(false);
  const look = Effect.gen(function* () {
    const status = yield* monitor.status;
    const now = yield* DateTime.now;
    const quietSince = O.getOrElse(status.lastSuccessAt, () => startedAt);
    const overdue = DateTime.isGreaterThanOrEqualTo(now, DateTime.addDuration(quietSince, SILENCE_LIMIT));
    const alreadyReported = yield* Ref.getAndSet(reported, overdue);
    if (overdue && !alreadyReported) {
      yield* Effect.logError("docket intake has not finished a cycle for six hours", {
        consecutiveFailures: status.consecutiveFailures,
        label: O.getOrElse(status.label, () => "none"),
        quietSince: DateTime.formatIso(quietSince),
        state: status.state,
      });
    }
  });
  return yield* Effect.sleep(LOOK_INTERVAL).pipe(Effect.andThen(look), Effect.forever);
});
