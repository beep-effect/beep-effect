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
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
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

const loopOptions = {
  intake: () => PipelineLayer,
  intervalMinutes: 5,
  reviewStores: Layer.build(makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: "/fixture/review-hub" }))),
  since: O.none(),
};

const rejectedKey = DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" });
const modelOut = DocketModelAccessError.make({ cause: "model:NetworkError", problem: "unavailable" });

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
      "stops on a rejected model key, before it reads or writes anything but the status file",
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
          label: "model: model:AuthenticationError",
          lastSuccessAt: "never",
          state: "stopped",
        });
        expect(written).toStrictEqual(NOTHING_WRITTEN);
        expect([listings, journal, files]).toStrictEqual([0, [], ["status.json"]]);
        assertNone(state.cursor);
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
          label: "model: model:NetworkError",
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
      "counts a cycle in which the provider failed every message as failed, writes nothing for it, and enters the message later",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(
          harness.beforeParalegal,
          Effect.fail(DocketIntakeError.make({ cause: "model:NetworkError", stage: "enter" }))
        );
        yield* Ref.set(harness.modelAnswers, [O.none(), O.some(modelOut)]);

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const during = yield* readStatus;
        const writtenDuring = yield* writes;
        const journal = yield* readDocketJournal(STATE_DIRECTORY);
        yield* Ref.set(harness.beforeParalegal, Effect.void);
        yield* TestClock.adjust("5 minutes");
        yield* asleepUntil(TEN_MINUTES);
        const after = yield* readStatus;
        const writtenAfter = yield* writes;

        expect(during).toStrictEqual({
          consecutiveFailures: 1,
          label: "enter: model:NetworkError",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(writtenDuring).toStrictEqual(NOTHING_WRITTEN);
        expect(journal).toStrictEqual([]);
        expect(after).toStrictEqual(RECOVERED);
        expect(writtenAfter).toStrictEqual(MESSAGE_ENTERED);
      })
    );
  });

  it.layer(loopLayer({ ...fixtureEnv, DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES: "2" }), { timeout: "10 seconds" })(
    (it) => {
      it.effect(
        "stops after the configured number of failed cycles in a row and does not poll again",
        Effect.fnUntraced(function* () {
          const harness = yield* PipelineHarness;
          yield* Ref.set(harness.listingFailures, [true, true]);

          const loop = yield* Effect.forkChild(docketLoop(loopOptions));
          yield* asleepUntil(FIVE_MINUTES);
          yield* TestClock.adjust("5 minutes");
          const ended = yield* Fiber.await(loop);
          yield* TestClock.adjust("1 hour");
          const status = yield* readStatus;
          const listings = yield* Ref.get(harness.listings);

          assertTrue(Exit.isFailure(ended));
          expect(status).toStrictEqual({
            consecutiveFailures: 2,
            label: "mailbox: transport",
            lastSuccessAt: "never",
            state: "stopped",
          });
          expect(listings).toBe(2);
        })
      );
    }
  );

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
        const lines = yield* logs.named("docket intake has not finished a cycle for six hours");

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
          DocketIntakeStore.of({ load: Effect.fail(unreadable), save: () => Effect.void })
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

        assertTrue(Exit.hasDies(ended));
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
      "seeds the cursor from the configured start time once the model answers",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness;
        yield* Ref.set(harness.messages, []);

        yield* Effect.forkChild(docketLoop(loopOptions));
        yield* asleepUntil(FIVE_MINUTES);
        const state = yield* Ref.get(harness.state);

        assertSome(state.cursor, "2030-01-01T06:00:00.000Z");
      })
    );
  });
});
