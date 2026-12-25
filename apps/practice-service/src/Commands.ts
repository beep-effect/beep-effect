/**
 * The commands of the practice service, built over injected layer wiring
 * so they run the same way against live services and against fakes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import {
  DocketFileStoreOptions,
  DocketRunSummary,
  DocketUndoReport,
  makeDocketFileJournalLayer,
  makeDocketFileStoreLayer,
} from "@beep/law-practice-server/DocketIntake";
import { makeReviewFilesLayer, ReviewFilesConfig } from "@beep/law-practice-server/ReviewFiles";
import { DocketIntakeError, DocketModelAccess, DocketPollOptions } from "@beep/law-practice-use-cases/DocketIntake";
import { M365AppOnlyConfigInput } from "@beep/m365";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { DocketIntakeAppConfigFromEnv } from "./docket/Config.ts";
import { DocketCycleReport, pollCycle, seedCursor, startOf } from "./docket/Cycle.ts";
import { DocketDryRunReport, dryRunCycle, prepareDryRun } from "./docket/DryRun.ts";
import { DocketQuestionPublisherLive } from "./docket/Questions.ts";
import { smoke } from "./docket/Smoke.ts";
import { DocketRunSelector, listRuns, undoDryRun, undoRun } from "./docket/Undo.ts";
import { PracticeServiceCommandError } from "./Errors.ts";
import { ReviewNoticeConfig, reviewNoticeFlags } from "./hub/Config.ts";
import { prepareNotice } from "./notice/Notice.ts";
import { runWith } from "./Run.ts";
import { serve } from "./Serve.ts";
import type * as DateTime from "effect/DateTime";
import type { DocketIntakeAppConfig } from "./docket/Config.ts";
import type { PracticeServiceWiring } from "./Wiring.ts";

const DEFAULT_INTERVAL_MINUTES = 5;

const intervalMinutes = Flag.Int("interval-minutes").pipe(
  Flag.withDefault(DEFAULT_INTERVAL_MINUTES),
  Flag.withDescription("Minutes between poll cycles.")
);

const write = Flag.Boolean("write").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Also create, find and delete one labelled test event.")
);

const since = Flag.String("since").pipe(
  Flag.withSchema(S.DateTimeUtcFromString),
  Flag.optional,
  Flag.withDescription("UTC instant to start reading from on a first run; ignored once a cursor is saved.")
);

const maxMessages = Flag.Int("max-messages").pipe(
  Flag.withSchema(S.Int.check(S.isGreaterThan(0))),
  Flag.optional,
  Flag.withDescription("Process at most this many pending messages, oldest first; the rest stay pending.")
);

const yes = Flag.Boolean("yes").pipe(Flag.withDefault(false), Flag.withDescription("Confirm that undo may write."));

const undoFlags = {
  dryRun: Flag.Boolean("dry-run").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Report what the undo would do and write nothing.")
  ),
  run: Flag.String("run").pipe(
    Flag.withSchema(DocketRunSelector),
    Flag.withDescription("Run id to undo, or `latest` for the newest run in the journal.")
  ),
  yes,
};

type PassFlags = {
  readonly maxMessages: O.Option<number>;
  readonly since: O.Option<DateTime.Utc>;
};

const isDocketIntakeError = S.is(DocketIntakeError);

const asCommandError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchIf(effect, isDocketIntakeError, (error) => Effect.fail(PracticeServiceCommandError.fromIntake(error)));

const printJson =
  <A>(encode: (value: A) => Effect.Effect<string, S.SchemaError>) =>
  (value: A) =>
    encode(value).pipe(Effect.orDie, Effect.flatMap(Console.log));

const printCycleReport = printJson(S.encodeEffect(S.fromJsonString(DocketCycleReport)));
const printDryRunReport = printJson(S.encodeEffect(S.fromJsonString(DocketDryRunReport)));
const printRunSummary = printJson(S.encodeEffect(S.fromJsonString(DocketRunSummary)));
const printUndoReport = printJson(S.encodeEffect(S.fromJsonString(DocketUndoReport)));

const pollOptions = (limit: O.Option<number>) => DocketPollOptions.make({ maxMessages: limit });

const journalUnderStoreLock = (config: DocketIntakeAppConfig) => {
  const options = DocketFileStoreOptions.make({ directory: config.stateDirectory });
  return makeDocketFileJournalLayer(options).pipe(Layer.provideMerge(makeDocketFileStoreLayer(options)));
};

const questionPublisher = (config: DocketIntakeAppConfig) =>
  O.match(config.reviewHubDirectory, {
    onNone: () => Layer.empty,
    onSome: (dataDirectory) =>
      DocketQuestionPublisherLive.pipe(Layer.provide(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory })))),
  });

const checkedCycle = Effect.fnUntraced(function* (
  config: DocketIntakeAppConfig,
  startAt: string,
  options: DocketPollOptions
) {
  const access = yield* DocketModelAccess;
  yield* seedCursor(startAt);
  yield* access.check.pipe(Effect.mapError(PracticeServiceCommandError.fromModelAccess));
  return yield* pollCycle(config, options);
});

/**
 * The handler of each command.
 *
 * **Gotchas**
 *
 * Pipeline and adapter failures preserve their own exit codes, including 3 for Graph throttling. Reports use one JSON line on stdout and logs use stderr. `poll` saves the start time of a first run, then checks the model, then reads messages, so a refused key writes that start time and nothing else.
 *
 * **Example** (Build the handlers over the live wiring)
 *
 * ```ts
 * import { makeHandlers } from "@/Commands"
 * import { liveWiring } from "@/Wiring"
 *
 * console.log(Object.keys(makeHandlers(liveWiring)))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const makeHandlers = <E1, R1, E2, R2, E3, R3, E4, R4>(
  wiring: PracticeServiceWiring<E1, R1, E2, R2, E3, R3, E4, R4>
) => ({
  dryRun: Effect.fnUntraced(function* (flags: PassFlags) {
    const config = yield* DocketIntakeAppConfigFromEnv;
    const startAt = yield* startOf({ config, since: flags.since });
    const { directory, saved } = yield* asCommandError(prepareDryRun(config));
    const report = yield* asCommandError(
      runWith(
        dryRunCycle({ config, options: pollOptions(flags.maxMessages), saved, startAt }),
        wiring.dryRun({ config, directory, initialSince: startAt })
      )
    );
    yield* printDryRunReport(report);
  }),
  notice: Effect.fnUntraced(function* (flags: typeof ReviewNoticeConfig.Encoded) {
    const config = yield* S.decodeEffect(ReviewNoticeConfig)(flags);
    const { send } = yield* prepareNotice({ config, mailbox: wiring.mailbox });
    const stores = makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: config.dataDirectory }));
    const outcome = yield* runWith(send, stores);
    yield* Console.log(outcome);
  }),
  poll: Effect.fnUntraced(function* (flags: PassFlags) {
    const config = yield* DocketIntakeAppConfigFromEnv;
    const startAt = yield* startOf({ config, since: flags.since });
    const report = yield* asCommandError(
      runWith(
        checkedCycle(config, startAt, pollOptions(flags.maxMessages)),
        Layer.merge(wiring.intake({ config, initialSince: startAt }), questionPublisher(config))
      )
    );
    yield* printCycleReport(report);
  }),
  runs: Effect.fnUntraced(function* () {
    const config = yield* DocketIntakeAppConfigFromEnv;
    const runs = yield* asCommandError(listRuns(config));
    yield* Effect.forEach(runs, printRunSummary, { concurrency: 1, discard: true });
  }),
  serve: (flags: { readonly intervalMinutes: number; readonly since: O.Option<DateTime.Utc> }) =>
    serve({ ...flags, wiring }),
  smoke: Effect.fnUntraced(function* (flags: { readonly write: boolean }) {
    const config = yield* DocketIntakeAppConfigFromEnv;
    yield* runWith(smoke(config, flags.write), wiring.mailbox(M365AppOnlyConfigInput.make(config.appOnly)));
  }),
  undo: Effect.fnUntraced(function* (flags: {
    readonly dryRun: boolean;
    readonly run: DocketRunSelector;
    readonly yes: boolean;
  }) {
    if (!flags.dryRun && !flags.yes) {
      return yield* PracticeServiceCommandError.refused(
        "undo deletes calendar entries and changes message categories; pass --yes, or --dry-run to look first"
      );
    }
    const config = yield* DocketIntakeAppConfigFromEnv;
    const graph = wiring.mailbox(M365AppOnlyConfigInput.make(config.appOnly));
    const report = yield* asCommandError(
      flags.dryRun
        ? runWith(undoDryRun(config, flags.run), graph)
        : runWith(undoRun(config, flags.run), Layer.merge(graph, journalUnderStoreLock(config)))
    );
    yield* printUndoReport(report);
  }),
});

/**
 * The `practice-service` command with its `serve`, `poll`, `dry-run`, `runs`,
 * `undo`, `smoke` and `notice` subcommands.
 *
 * **Details**
 *
 * `serve` reads its settings from the environment only. A required flag that
 * is missing would stop the whole process, where a missing setting stops only
 * the loop that needs it.
 *
 * **Example** (Build the command over the live wiring)
 *
 * ```ts
 * import { makeCommand } from "@/Commands"
 * import { liveWiring } from "@/Wiring"
 *
 * console.log(makeCommand(liveWiring))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const makeCommand = <E1, R1, E2, R2, E3, R3, E4, R4>(
  wiring: PracticeServiceWiring<E1, R1, E2, R2, E3, R3, E4, R4>
) => {
  const handlers = makeHandlers(wiring);
  return Command.make("practice-service").pipe(
    Command.withDescription("Docket intake, the review hub and the daily notice."),
    Command.withSubcommands([
      Command.make("serve", { intervalMinutes, since }, handlers.serve).pipe(
        Command.withDescription("Run every loop the environment switches on until it is stopped.")
      ),
      Command.make("poll", { maxMessages, since }, handlers.poll).pipe(
        Command.withDescription("Run one poll cycle, write the digests that are owed, and print its run id and counts.")
      ),
      Command.make("dry-run", { maxMessages, since }, handlers.dryRun).pipe(
        Command.withDescription("Run one pass that calls the agents and writes nothing; print what it would write.")
      ),
      Command.make("runs", {}, handlers.runs).pipe(
        Command.withDescription("Print one line per run in the write journal, newest first.")
      ),
      Command.make("undo", undoFlags, handlers.undo).pipe(
        Command.withDescription("Take back one run's writes; needs --yes unless --dry-run.")
      ),
      Command.make("smoke", { write }, handlers.smoke).pipe(
        Command.withDescription("Check the mailbox connection; read-only unless --write is given.")
      ),
      Command.make("notice", reviewNoticeFlags, handlers.notice).pipe(
        Command.withDescription("Email the attorney how many questions wait today, at most once a day.")
      ),
    ])
  );
};
