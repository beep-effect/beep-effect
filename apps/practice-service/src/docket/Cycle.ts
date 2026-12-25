/**
 * The docket intake poll cycle and the loop that repeats it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import {
  DocketIntakeJournal,
  DocketRunId,
  recordDocketRunCompleted,
  writeDigestFile,
} from "@beep/law-practice-server/DocketIntake";
import { docketDayInZone } from "@beep/law-practice-use-cases/DailyNotice";
import {
  DocketIntake,
  DocketIntakeError,
  DocketIntakeState,
  DocketIntakeStore,
  DocketModelAccess,
  DocketModelAccessError,
  DocketPollOptions,
  DocketPollReport,
} from "@beep/law-practice-use-cases/DocketIntake";
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore";
import { Order as LocalDateOrder } from "@beep/schema/LocalDate";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { DigestProgress, digestDayDue } from "./Digest.ts";
import { DocketQuestionPublisher } from "./Questions.ts";
import { DocketLoopMonitor } from "./Status.ts";
import type { LocalDate } from "@beep/schema/LocalDate";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as Schedule from "effect/Schedule";
import type { DocketIntakeAppConfig } from "./Config.ts";

const $I = $PracticeServiceId.create("docket/Cycle");

/**
 * What one poll cycle did: its run id and the pipeline's counts. It carries
 * ids and counts only.
 *
 * **Example** (Read the report fields)
 *
 * ```ts
 * import { DocketCycleReport } from "@/docket/Cycle"
 *
 * console.log(Object.keys(DocketCycleReport.fields))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocketCycleReport extends S.Opaque<DocketCycleReport, { readonly brand: unique symbol }>()(
  S.Struct({
    runId: DocketRunId.annotateKey({ description: "Id of the run; `undo --run` takes it back." }),
    ...DocketPollReport.fields,
  }).pipe($I.annoteSchema("DocketCycleReport", { description: "Run id and counts of one docket intake poll cycle." }))
) {}

/**
 * **Example** (Wrap a defect)
 *
 * ```ts
 * import { DocketCycleDefect } from "@/docket/Cycle"
 *
 * console.log(DocketCycleDefect.make({ cause: "unexpected" })._tag) // "DocketCycleDefect"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DocketCycleDefect extends S.TaggedError<DocketCycleDefect, { readonly brand: unique symbol }>(
  $I`DocketCycleDefect`
)(
  "DocketCycleDefect",
  { cause: S.Defect({ includeStack: true }).annotateKey({ description: "What the cycle died of." }) },
  $I.annote("DocketCycleDefect", { description: "A poll cycle ended with a defect and counts as a failed cycle." })
) {}

const withoutModelPrefix = Str.replace(/^model:\s*/u, "");

/**
 * Short label of what stopped or failed the docket loop, for the log and the
 * status file.
 *
 * **Details**
 *
 * A pipeline failure reads as its stage and cause, a model failure as
 * `model: <reason>`, a review store failure as `store: <reason>` and a defect
 * as `defect`. Everything else that can end the loop is a setting, so it reads
 * as `settings`. The label never carries message content, a value or an id.
 *
 * **Example** (Label a mailbox failure)
 *
 * ```ts
 * import { DocketIntakeError } from "@beep/law-practice-use-cases/DocketIntake"
 * import { docketLoopLabel } from "@/docket/Cycle"
 *
 * console.log(docketLoopLabel(DocketIntakeError.make({ cause: "transport", stage: "mailbox" }))) // "mailbox: transport"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const docketLoopLabel = (error: unknown): string =>
  Match.value(error).pipe(
    Match.when(S.is(DocketIntakeError), ({ cause, stage }) => `${stage}: ${cause}`),
    Match.when(S.is(DocketModelAccessError), ({ cause }) => `model: ${withoutModelPrefix(cause)}`),
    Match.when(S.is(ReviewItemStoreError), ({ reason }) => `store: ${reason}`),
    Match.when(S.is(DocketCycleDefect), () => "defect"),
    Match.orElse(() => "settings")
  );

/**
 * The instant a first run starts reading from: the one asked for, else the
 * configured one, else now.
 *
 * **Example** (Reference the start)
 *
 * ```ts
 * import { startOf } from "@/docket/Cycle"
 *
 * console.log(startOf)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const startOf = Effect.fn("DocketIntakeApp.startOf")(function* ({
  config,
  since,
}: {
  readonly config: DocketIntakeAppConfig;
  readonly since: O.Option<DateTime.Utc>;
}) {
  const now = yield* DateTime.now;
  return DateTime.formatIso(
    O.getOrElse(
      O.orElse(since, () => config.startAt),
      () => now
    )
  );
});

/**
 * Give a first run its starting point: when no cursor has been saved yet, save
 * one at the start time, so a restart continues from there instead of from
 * the time of the restart.
 *
 * **Example** (Describe a cursor seed)
 *
 * ```ts
 * import { seedCursor } from "@/docket/Cycle"
 *
 * console.log(seedCursor("2030-01-01T00:00:00.000Z"))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const seedCursor = Effect.fn("DocketIntakeApp.seedCursor")(function* (startAt: string) {
  const store = yield* DocketIntakeStore;
  const state = yield* store.load;
  if (O.isSome(state.cursor)) {
    return;
  }
  yield* store.save(
    DocketIntakeState.make({
      cursor: O.some(startAt),
      digestedThrough: state.digestedThrough,
      ledger: state.ledger,
    })
  );
  yield* Effect.logInfo("docket intake cursor seeded");
});

const writeDayDigest = Effect.fn("DocketIntakeApp.writeDayDigest")(function* (directory: string, day: LocalDate) {
  const intake = yield* DocketIntake;
  const digest = yield* intake.writeDigest(day);
  yield* writeDigestFile({ day, directory, text: digest.bodyText });
  yield* Effect.logInfo("docket intake digest written", {
    day: day.toISOString(),
    entered: digest.entered,
    failed: digest.failed,
    needsReview: digest.needsReview,
    notDocket: digest.notDocket,
  });
});

const MAX_DIGESTS_PER_CYCLE = 62;

const earliestProcessedDay = (state: DocketIntakeState): O.Option<LocalDate> =>
  A.head(
    A.sort(
      A.map(R.values(state.ledger), (record) => record.processedOn),
      LocalDateOrder
    )
  );

const writeOwedDigests: (
  config: DocketIntakeAppConfig,
  today: LocalDate,
  remaining: number
) => Effect.Effect<void, DocketIntakeError, DocketIntake | DocketIntakeStore | FileSystem.FileSystem | Path.Path> =
  Effect.fnUntraced(function* (config, today, remaining) {
    if (remaining === 0) {
      return;
    }
    const store = yield* DocketIntakeStore;
    const state = yield* store.load;
    const due = digestDayDue(
      today,
      DigestProgress.make({
        digestedThrough: state.digestedThrough,
        earliestProcessed: earliestProcessedDay(state),
      })
    );
    if (O.isNone(due)) {
      return;
    }
    yield* writeDayDigest(config.stateDirectory, due.value);
    yield* writeOwedDigests(config, today, remaining - 1);
  });

/**
 * One cycle: start a run in the journal, poll the mailbox, then write every
 * digest that is owed. Logs ids and counts only.
 *
 * **Details**
 *
 * Every write of the cycle is journaled under the run id it starts with.
 * The options may bound the cycle to the oldest pending messages. The
 * practice day is read again for each message and before the digests, so a
 * cycle that runs past midnight goes on with the new day. A digest is
 * owed for each day that is over and not digested yet, so after an outage the
 * missed days are digested one by one, earliest first. One cycle writes at
 * most 62 digests; a longer gap is closed by the cycles after it.
 *
 * **Gotchas**
 *
 * Record every run, including runs without writes, so run listing and undo can find it.
 *
 * **Example** (Reference one poll cycle)
 *
 * ```ts
 * import { pollCycle } from "@/docket/Cycle"
 *
 * console.log(pollCycle)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const pollCycle = Effect.fn("DocketIntakeApp.pollCycle")(function* (
  config: DocketIntakeAppConfig,
  options: DocketPollOptions = DocketPollOptions.make({})
) {
  const intake = yield* DocketIntake;
  const runId = yield* (yield* DocketIntakeJournal).beginRun;
  const currentDay = Effect.map(DateTime.now, (now) => docketDayInZone(now, config.timeZone));

  const report = yield* intake.pollOnce(currentDay, options);
  yield* recordDocketRunCompleted(report);

  const store = yield* DocketIntakeStore;
  const serviceOption2 = yield* Effect.serviceOption(DocketQuestionPublisher);
  yield* O.match(serviceOption2, {
    onNone: () => Effect.void,
    onSome: (publisher) => Effect.flatMap(store.load, publisher.publish),
  });
  yield* Effect.logInfo("docket intake poll finished", {
    entered: report.entered,
    failed: report.failed,
    needsReview: report.needsReview,
    notDocket: report.notDocket,
    processed: report.processed,
    runId,
    seen: report.seen,
  });

  const today = yield* currentDay;
  yield* writeOwedDigests(config, today, MAX_DIGESTS_PER_CYCLE);
  return DocketCycleReport.make({ ...report, runId });
});

const isRejectedModel = (error: DocketCycleDefect | DocketIntakeError | DocketModelAccessError) =>
  S.is(DocketModelAccessError)(error) && error.problem === "rejected";

/**
 * Repeat the poll cycle on a schedule until the model refuses its key.
 *
 * **Details**
 *
 * The cursor is seeded first. That reads the saved state, so an unreadable
 * store ends the loop before anything else is asked or written. The model is
 * checked before the first cycle and again after every cycle that was not
 * good, always before a message is read and before a run is begun in the
 * journal. A cycle is good when it finished and left no message failing.
 *
 * A model that does not answer, a pipeline failure, a defect and messages that
 * are still failing each count as a failed cycle: the status file and the log
 * get a label and the number of failures in a row, and the loop goes on, for
 * as long as the outage lasts. A good cycle resets that number.
 *
 * **Example** (Reference the scheduled loop)
 *
 * ```ts
 * import { pollOnSchedule } from "@/docket/Cycle"
 *
 * console.log(pollOnSchedule)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const pollOnSchedule = Effect.fn("DocketIntakeApp.pollOnSchedule")(function* <Out, R>(options: {
  readonly config: DocketIntakeAppConfig;
  readonly schedule: Schedule.Schedule<Out, unknown, never, R>;
  readonly startAt: string;
}) {
  const access = yield* DocketModelAccess;
  const monitor = yield* DocketLoopMonitor;
  const modelUnproven = yield* Ref.make(true);
  yield* seedCursor(options.startAt);

  const recordFailure = Effect.fnUntraced(function* (label: string) {
    yield* Ref.set(modelUnproven, true);
    const { consecutiveFailures } = yield* monitor.failed(label);
    yield* Effect.logError("docket intake cycle failed", { consecutiveFailures, label });
  });

  const cycle = Effect.gen(function* () {
    const checkFirst = yield* Ref.get(modelUnproven);
    if (checkFirst) {
      yield* access.check;
    }
    const { failed } = yield* pollCycle(options.config);
    if (failed > 0) {
      return yield* recordFailure(`messages: ${failed} still failing`);
    }
    yield* Ref.set(modelUnproven, false);
    yield* monitor.succeeded;
  });

  // decision: docket-outage-never-stops-the-loop
  yield* cycle.pipe(
    Effect.catchDefect((defect) =>
      Effect.logError("docket intake cycle died", Cause.die(defect)).pipe(
        Effect.andThen(Effect.fail(DocketCycleDefect.make({ cause: defect })))
      )
    ),
    Effect.catchIf(P.not(isRejectedModel), flow(docketLoopLabel, recordFailure)),
    Effect.repeat(options.schedule)
  );
});
