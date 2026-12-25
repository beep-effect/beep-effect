/**
 * Docket loop proofs: the real pipeline over in-memory ports, driven by the
 * test clock. They show what the loop writes, and what its status file says,
 * when the model, the mailbox, the store or a setting is wrong.
 */
import { readDocketJournal } from "@beep/law-practice-server/DocketIntake";
import { makeReviewFilesLayer, ReviewFilesConfig } from "@beep/law-practice-server/ReviewFiles";
import {
  DocketIntakeError,
  DocketIntakeStore,
  DocketModelAccessError,
} from "@beep/law-practice-use-cases/DocketIntake";
import { ReviewItemStoreError } from "@beep/law-practice-use-cases/ReviewItemStore";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";
import { docketLoop } from "@/docket/Loop";
import { asleepUntil } from "../support/Eventually.ts";
import { CapturedLogs, CapturedLogsLayer } from "../support/Logs.ts";
import { fixtureEnv, STATE_DIRECTORY } from "./support/Config.ts";
import { CryptoLayer, FilesLayer, PipelineHarness, PipelineLayer } from "./support/Pipeline.ts";
import { readStatus, STATUS_FILE } from "./support/StatusFile.ts";

const FIVE_MINUTES = 300_000;
const TEN_MINUTES = 600_000;
const FIFTEEN_MINUTES = 900_000;
const HOUR = 3_600_000;

const loopLayer = (env: Readonly<Record<string, string>> = fixtureEnv) =>
  Layer.mergeAll(
    PipelineLayer,
    FilesLayer,
    CryptoLayer,
    CapturedLogsLayer,
    ConfigProvider.layer(ConfigProvider.fromUnknown(env))
  );

const LoopLayer = loopLayer();
const { DOCKET_INTAKE_MAILBOX: _mailbox, ...envWithoutMailbox } = fixtureEnv;
const { DOCKET_INTAKE_START_AT: _startAt, ...envWithoutStart } = fixtureEnv;

const SIX_HOURS = "docket intake has not finished a cycle for six hours";
const LOCK_HELD = "docket intake waits: another process holds the state directory";
const LEFT_ALONE = "docket intake status file is left to the process that holds the state directory";
const NOT_STARTED = "docket intake could not start and is tried again";

const LOCK_FILE = `${STATE_DIRECTORY}/state.lock`;
const RUNNING_ELSEWHERE = '{"changedAt":"2030-01-01T00:00:00.000Z","consecutiveFailures":0,"state":"running"}';
const LOCK_OF_PROCESS_777 = '{"bootId":"","pid":"777","startTime":"2000","startedAt":"2030-01-01T00:00:00.000Z"}';
const STAT_OF_PROCESS_777 = "777 (docket) S 1 1 1 0 -1 4194560 100 0 0 0 1 1 0 0 20 0 1 0 2000 1000 200\n";

const loopOptions = {
  intake: () => PipelineLayer,
  intervalMinutes: 5,
  reviewStores: Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: "/fixture/review-hub" }))),
  since: O.none(),
};

const rejectedKey = DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" });
const modelOut = DocketModelAccessError.make({ cause: "model:NetworkError", problem: "unavailable" });

const lockHeld = DocketIntakeError.make({ cause: "state-locked", scope: "service", stage: "store" });
const graphDown = DocketIntakeError.make({ cause: "transport", scope: "service", stage: "mailbox" });

type Start = {
  readonly heldAtOnce: number;

  readonly initialSince: string;
};

const intakeWithFailingStarts = Effect.fnUntraced(function* <E>(failures: ReadonlyArray<E>) {
  const pending = yield* Ref.make(failures);
  const held = yield* Ref.make(0);
  const starts = yield* Ref.make<ReadonlyArray<Start>>([]);
  const start = Effect.fnUntraced(function* (initialSince: string) {
    const heldAtOnce = yield* Effect.acquireRelease(
      Ref.updateAndGet(held, (count) => count + 1),
      () => Ref.update(held, (count) => count - 1)
    );
    yield* Ref.update(starts, A.append({ heldAtOnce, initialSince }));
    const next = yield* Ref.getAndUpdate(pending, A.drop(1));
    yield* O.match(A.head(next), {
      onNone: () => Effect.void,
      onSome: (error) => Effect.fail(error),
    });
  });
  return {
    intake: ({ initialSince }: { readonly initialSince: string }) =>
      Layer.merge(PipelineLayer, Layer.effectDiscard(start(initialSince))),
    starts: Ref.get(starts),
  };
});

const anHourPasses = Effect.fnUntraced(function* (hour: number) {
  yield* TestClock.adjust("1 hour");
  yield* asleepUntil((hour + 1) * HOUR);
});

const writes = Effect.gen(function* () {
  const harness = yield* PipelineHarness;
  const entries = yield* Ref.get(harness.entries);
  const marked = yield* Ref.get(harness.marked);
  const state = yield* Ref.get(harness.state);
  return { entries: HashMap.size(entries), ledger: R.keys(state.ledger), marked };
});

const NOTHING_WRITTEN = { entries: 0, ledger: [], marked: [] };
const MESSAGE_ENTERED = { entries: 5, ledger: ["m1"], marked: ["m1"] };
const RECOVERED = {
  consecutiveFailures: 0,
  label: "none",
  lastSuccessAt: "1970-01-01T00:05:00.000Z",
  state: "running",
};

describe("@beep/practice-service docket loop", () => {
  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops on a rejected model key, before it reads or writes anything but the start time and the status file",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const fs = yield* FileSystem.FileSystem;
        yield* Ref.set(harness.modelAnswers, [O.some(rejectedKey)]);

        const failure = yield* Effect.flip(docketLoop(loopOptions));
        const status = yield* readStatus;
        const written = yield* writes;
        const journal = yield* readDocketJournal(STATE_DIRECTORY);
        const files = yield* fs.readDirectory(STATE_DIRECTORY);
        const listings = yield* Ref.get(harness.listings);
        const state = yield* Ref.get(harness.state);

        expect(failure).toStrictEqual(rejectedKey);
        expect(status).toStrictEqual({
          consecutiveFailures: 0,
          label: "model: AuthenticationError",
          lastSuccessAt: "never",
          state: "stopped",
        });
        expect(written).toStrictEqual(NOTHING_WRITTEN);
        expect([listings, journal, files]).toStrictEqual([0, [], ["status.json"]]);
        assertSome(state.cursor, "2030-01-01T06:00:00.000Z");
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "recovers by itself in a later cycle when the model does not answer at start-up",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(harness.modelAnswers, [O.some(modelOut)]);

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const during = yield* readStatus;
        const writtenDuring = yield* writes;
        const listingsDuring = yield* Ref.get(harness.listings);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const after = yield* readStatus;
        const writtenAfter = yield* writes;

        expect(during).toStrictEqual({
          consecutiveFailures: 1,
          label: "model: NetworkError",
          lastSuccessAt: "never",
          state: "running",
        });
        expect([writtenDuring, listingsDuring]).toStrictEqual([NOTHING_WRITTEN, 0]);
        expect(after).toStrictEqual(RECOVERED);
        expect(writtenAfter).toStrictEqual(MESSAGE_ENTERED);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "is not good while a message is failing: keeps the last success, asks the model again and enters the message later",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const arriving = yield* Ref.getAndSet(harness.messages, []);
        yield* Ref.set(
          harness.beforeParalegal,
          Effect.fail(DocketIntakeError.make({ cause: "model:NetworkError", scope: "service", stage: "enter" }))
        );

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        yield* Ref.set(harness.messages, arriving);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const during = yield* readStatus;
        const writtenDuring = yield* writes;
        const checksDuring = yield* Ref.get(harness.modelChecks);
        yield* Ref.set(harness.beforeParalegal, Effect.void);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(FIFTEEN_MINUTES);
        const after = yield* readStatus;
        const writtenAfter = yield* writes;
        const checksAfter = yield* Ref.get(harness.modelChecks);

        expect(during).toStrictEqual({
          consecutiveFailures: 1,
          label: "messages: 1 still failing",
          lastSuccessAt: "1970-01-01T00:00:00.000Z",
          state: "running",
        });
        expect(writtenDuring).toStrictEqual({ entries: 0, ledger: ["m1"], marked: [] });
        expect(after).toStrictEqual({ ...RECOVERED, lastSuccessAt: "1970-01-01T00:10:00.000Z" });
        expect(writtenAfter).toStrictEqual(MESSAGE_ENTERED);
        expect([checksDuring, checksAfter]).toStrictEqual([1, 2]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "20 seconds" })((it) => {
    it.effect(
      "goes on through an outage of a day and recovers in the first cycle after it",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const logs = yield* CapturedLogs;
        yield* Ref.set(harness.listingFailures, A.replicate(true, 24));

        yield* Effect.forkChild(docketLoop({ ...loopOptions, intervalMinutes: 60 }));
        yield* asleepUntil(HOUR);
        yield* Effect.forEach(A.range(1, 23), anHourPasses, { concurrency: 1, discard: true });
        const during = yield* readStatus;
        const writtenDuring = yield* writes;
        yield* anHourPasses(24);
        const after = yield* readStatus;
        const writtenAfter = yield* writes;
        const lines = yield* logs.named(SIX_HOURS);

        expect(during).toStrictEqual({
          consecutiveFailures: 24,
          label: "mailbox: transport",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(writtenDuring).toStrictEqual(NOTHING_WRITTEN);
        expect(after).toStrictEqual({ ...RECOVERED, lastSuccessAt: "1970-01-02T00:00:00.000Z" });
        expect(writtenAfter).toStrictEqual(MESSAGE_ENTERED);
        expect(lines).toHaveLength(1);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops on a model key rejected while it runs, and does not poll again",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(harness.listingFailures, [true]);
        yield* Ref.set(harness.modelAnswers, [O.none(), O.some(rejectedKey)]);

        const loop = yield* docketLoop(loopOptions).pipe(Effect.flip, Effect.forkChild);
        yield* asleepUntil(FIVE_MINUTES);
        yield* TestClock.adjust("5 minutes");
        const failure = yield* Fiber.join(loop);
        yield* TestClock.adjust("1 hour");
        const status = yield* readStatus;
        const listings = yield* Ref.get(harness.listings);
        const written = yield* writes;

        expect(failure).toStrictEqual(rejectedKey);
        expect(status).toStrictEqual({
          consecutiveFailures: 1,
          label: "model: AuthenticationError",
          lastSuccessAt: "never",
          state: "stopped",
        });
        expect(listings).toBe(1);
        expect(written).toStrictEqual(NOTHING_WRITTEN);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "waits while another process holds the state directory, leaves that process's status file alone, and then starts",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const fs = yield* FileSystem.FileSystem;
        const logs = yield* CapturedLogs;
        const { intake } = yield* intakeWithFailingStarts([lockHeld, lockHeld]);
        yield* fs.makeDirectory(STATE_DIRECTORY, { recursive: true });
        yield* fs.writeFileString(STATUS_FILE, RUNNING_ELSEWHERE);

        yield* Effect.forkChild(docketLoop({ ...loopOptions, intake }));
        yield* asleepUntil(FIVE_MINUTES);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const during = yield* fs.readFileString(STATUS_FILE);
        const checksDuring = yield* Ref.get(harness.modelChecks);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(FIFTEEN_MINUTES);
        const after = yield* readStatus;
        const warnings = yield* logs.named(LOCK_HELD);

        expect(during).toBe(RUNNING_ELSEWHERE);
        expect(checksDuring).toBe(0);
        expect(after).toStrictEqual({ ...RECOVERED, lastSuccessAt: "1970-01-01T00:10:00.000Z" });
        expect(warnings).toStrictEqual(A.replicate({ level: "Warn", parts: [LOCK_HELD] }, 2));
      })
    );
  });

  it.layer(loopLayer(envWithoutStart), { timeout: "10 seconds" })((it) => {
    it.effect(
      "starts again after each failed start, with the first start time and nothing of the failed one left open",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const logs = yield* CapturedLogs;
        const { intake, starts } = yield* intakeWithFailingStarts([graphDown, graphDown]);
        yield* Ref.set(harness.messages, []);

        yield* Effect.forkChild(docketLoop({ ...loopOptions, intake }));
        yield* asleepUntil(FIVE_MINUTES);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const during = yield* readStatus;
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(FIFTEEN_MINUTES);
        const after = yield* readStatus;
        const state = yield* Ref.get(harness.state);
        const started = yield* starts;
        const lines = yield* logs.named(NOT_STARTED);

        expect(during).toStrictEqual({
          consecutiveFailures: 2,
          label: "mailbox: transport",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(after).toStrictEqual({ ...RECOVERED, lastSuccessAt: "1970-01-01T00:10:00.000Z" });
        expect(started).toStrictEqual(A.replicate({ heldAtOnce: 1, initialSince: "1970-01-01T00:00:00.000Z" }, 3));
        assertSome(state.cursor, "1970-01-01T00:00:00.000Z");
        expect(lines).toStrictEqual(
          A.map([1, 2], (consecutiveFailures) => ({
            level: "Error",
            parts: [NOT_STARTED, { consecutiveFailures, label: "mailbox: transport" }],
          }))
        );
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "logs the six-hour line also while it cannot start",
      Effect.fnUntraced(function* () {
        const logs = yield* CapturedLogs;
        const { intake } = yield* intakeWithFailingStarts(A.replicate(graphDown, 8));

        yield* Effect.forkChild(docketLoop({ ...loopOptions, intake, intervalMinutes: 60 }));
        yield* asleepUntil(HOUR);
        yield* Effect.forEach(A.range(1, 7), anHourPasses, { concurrency: 1, discard: true });
        const lines = yield* logs.named(SIX_HOURS);

        expect(A.map(lines, ({ level }) => level)).toStrictEqual(["Error"]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops at the first try when the pipeline cannot be built because of a setting",
      Effect.fnUntraced(function* () {
        const { intake, starts } = yield* intakeWithFailingStarts(["fixture setting"]);

        const failure = yield* Effect.flip(docketLoop({ ...loopOptions, intake }));
        const status = yield* readStatus;
        const started = yield* starts;

        expect(failure).toBe("fixture setting");
        expect([status.state, status.label]).toStrictEqual(["stopped", "settings"]);
        expect(started).toHaveLength(1);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops when the review store cannot be opened, and says why",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const closed = ReviewItemStoreError.make({ cause: O.none(), operation: "read", reason: "fixture reason" });

        const failure = yield* Effect.flip(docketLoop({ ...loopOptions, reviewStores: Effect.fail(closed) }));
        const status = yield* readStatus;
        const checks = yield* Ref.get(harness.modelChecks);

        expect(failure).toStrictEqual(closed);
        expect([status.state, status.label, checks]).toStrictEqual(["stopped", "store: fixture reason", 0]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "leaves the status file as it is when it is interrupted",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;

        const loop = yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const before = yield* fs.readFileString(STATUS_FILE);
        yield* Fiber.interrupt(loop);
        const after = yield* fs.readFileString(STATUS_FILE);

        expect(after).toBe(before);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "counts a cycle that dies as a failed cycle and polls again",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const logs = yield* CapturedLogs;
        yield* Ref.set(harness.beforeParalegal, Effect.die("fixture defect"));

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const during = yield* readStatus;
        yield* Ref.set(harness.beforeParalegal, Effect.void);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const after = yield* readStatus;
        const died = yield* logs.named("docket intake cycle died");

        expect(during).toStrictEqual({
          consecutiveFailures: 1,
          label: "defect",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(after).toStrictEqual(RECOVERED);
        expect(died).toStrictEqual([{ level: "Error", parts: ["docket intake cycle died"] }]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "reports a cycle that hangs, because the six-hour watch runs beside the loop",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const logs = yield* CapturedLogs;
        yield* Ref.set(harness.beforeParalegal, Effect.never);

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(60_000);
        yield* TestClock.adjust("6 hours");
        const lines = yield* logs.named(SIX_HOURS);

        expect(A.map(lines, ({ level }) => level)).toStrictEqual(["Error"]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops on a store it cannot read, before it checks the model or lists the mailbox",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        const unreadable = DocketIntakeError.make({ cause: "state-unreadable", stage: "store" });
        const store = Layer.succeed(
          DocketIntakeStore,
          DocketIntakeStore.of({ load: Effect.fail(unreadable), save: Effect.fnUntraced(function* () {}) })
        );

        const failure = yield* Effect.flip(
          docketLoop({ ...loopOptions, intake: () => Layer.merge(PipelineLayer, store) })
        );
        const status = yield* readStatus;
        const checks = yield* Ref.get(harness.modelChecks);
        const listings = yield* Ref.get(harness.listings);

        expect(failure).toStrictEqual(unreadable);
        expect([status.state, status.label]).toStrictEqual(["stopped", "store: state-unreadable"]);
        expect([checks, listings]).toStrictEqual([0, 0]);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "records a loop that dies outside a cycle as stopped by a defect",
      Effect.fnUntraced(function* () {
        const dying = Layer.effectDiscard(Effect.die("fixture defect"));

        const ended = yield* Effect.exit(
          docketLoop({ ...loopOptions, intake: () => Layer.merge(PipelineLayer, dying) })
        );
        const status = yield* readStatus;
        const died = Exit.hasDies(ended);

        assertTrue(died);
        expect([status.state, status.label]).toStrictEqual(["stopped", "defect"]);
      })
    );
  });

  it.layer(loopLayer(envWithoutMailbox), { timeout: "10 seconds" })((it) => {
    it.effect(
      "records a missing setting as a stopped loop",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;

        const ended = yield* Effect.exit(docketLoop(loopOptions));
        const status = yield* readStatus;
        const checks = yield* Ref.get(harness.modelChecks);

        assertTrue(Exit.isFailure(ended));
        expect([status.state, status.label, checks]).toStrictEqual(["stopped", "settings", 0]);
      })
    );
  });

  it.layer(loopLayer(envWithoutMailbox), { timeout: "10 seconds" })((it) => {
    it.effect(
      "leaves the status file of the process that holds the state directory alone when a setting is missing",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const logs = yield* CapturedLogs;
        yield* fs.makeDirectory(STATE_DIRECTORY, { recursive: true });
        yield* fs.makeDirectory("/proc/777", { recursive: true });
        yield* fs.writeFileString("/proc/777/stat", STAT_OF_PROCESS_777);
        yield* fs.writeFileString(LOCK_FILE, LOCK_OF_PROCESS_777);
        yield* fs.writeFileString(STATUS_FILE, RUNNING_ELSEWHERE);

        const ended = yield* Effect.exit(docketLoop(loopOptions));
        const status = yield* fs.readFileString(STATUS_FILE);
        const lock = yield* fs.readFileString(LOCK_FILE);
        const files = yield* fs.readDirectory(STATE_DIRECTORY);
        const warnings = yield* logs.named(LEFT_ALONE);

        assertTrue(Exit.isFailure(ended));
        expect([status, lock]).toStrictEqual([RUNNING_ELSEWHERE, LOCK_OF_PROCESS_777]);
        expect(files).toHaveLength(2);
        expect(warnings).toStrictEqual([{ level: "Warn", parts: [LEFT_ALONE] }]);
      })
    );
  });

  it.layer(loopLayer({ ...fixtureEnv, DOCKET_INTAKE_STATE_DIR: "" }), { timeout: "10 seconds" })((it) => {
    it.effect(
      "stops without a status file when the state directory setting itself is wrong",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;

        const ended = yield* Effect.exit(docketLoop(loopOptions));
        const exists = yield* fs.exists(STATUS_FILE);

        assertTrue(Exit.isFailure(ended));
        expect(exists).toBe(false);
      })
    );
  });

  it.layer(LoopLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "seeds the cursor from the configured start time before it asks the model",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(harness.modelAnswers, [O.some(modelOut)]);

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const state = yield* Ref.get(harness.state);
        const listings = yield* Ref.get(harness.listings);

        assertSome(state.cursor, "2030-01-01T06:00:00.000Z");
        expect(listings).toBe(0);
      })
    );
  });
});
