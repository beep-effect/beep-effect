/**
 * The docket loop's status file and the six-hour watch, over an in-memory
 * file system and the test clock.
 */
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as S from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { DocketLoopMonitor, makeDocketLoopMonitorLayer, watchDocketLoop } from "@/docket/Status";
import { asleepUntil } from "../support/Eventually.ts";
import { CapturedLogs, CapturedLogsLayer } from "../support/Logs.ts";
import { FilesLayer, STATE_DIRECTORY } from "./support/Pipeline.ts";
import { readStatus, STATUS_FILE, summaryOf } from "./support/StatusFile.ts";

const StatusLayer = Layer.merge(FilesLayer, CapturedLogsLayer);
const WatchLayer = makeDocketLoopMonitorLayer(O.none()).pipe(Layer.provideMerge(StatusLayer));

const UNREADABLE = "docket intake status file was unreadable and is replaced";
const NOT_WRITTEN = "docket intake status file was not written";
const SIX_HOURS = "docket intake has not finished a cycle for six hours";

const decodeJson = S.decodeEffect(S.UnknownFromJsonString);

const startMonitor = Effect.fnUntraced(function* (directory: O.Option<string>) {
  const services = yield* Layer.build(makeDocketLoopMonitorLayer(directory));
  return Context.get(services, DocketLoopMonitor);
});

const denied = (method: string) =>
  PlatformError.systemError({
    _tag: "PermissionDenied",
    method,
    module: "FileSystem",
    pathOrDescriptor: STATUS_FILE,
  });

describe("@beep/practice-service docket loop status", () => {
  it.layer(StatusLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "writes the file on the first start, and again on each change, without leaving a temporary file",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const monitor = yield* startMonitor(O.some(STATE_DIRECTORY));

        yield* monitor.started;
        const contents = yield* fs.readFileString(STATUS_FILE);
        const first = yield* decodeJson(contents);
        yield* TestClock.adjust("5 minutes");
        yield* monitor.failed("mailbox: transport");
        const failed = yield* readStatus;
        yield* monitor.succeeded;
        const succeeded = yield* readStatus;
        yield* monitor.stopped("settings");
        const stopped = yield* readStatus;
        const files = yield* fs.readDirectory(STATE_DIRECTORY);

        expect(first).toStrictEqual({
          changedAt: "1970-01-01T00:00:00.000Z",
          consecutiveFailures: 0,
          state: "running",
        });
        expect([failed, succeeded, stopped]).toStrictEqual([
          { consecutiveFailures: 1, label: "mailbox: transport", lastSuccessAt: "never", state: "running" },
          { consecutiveFailures: 0, label: "none", lastSuccessAt: "1970-01-01T00:05:00.000Z", state: "running" },
          { consecutiveFailures: 0, label: "settings", lastSuccessAt: "1970-01-01T00:05:00.000Z", state: "stopped" },
        ]);
        expect(files).toStrictEqual(["status.json"]);
      })
    );
  });

  it.layer(StatusLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "keeps the last success, and nothing else, of the file an earlier start left",
      Effect.fnUntraced(function* () {
        const earlier = yield* startMonitor(O.some(STATE_DIRECTORY));
        yield* earlier.succeeded;
        yield* earlier.failed("mailbox: transport");
        yield* earlier.stopped("mailbox: transport");
        yield* TestClock.adjust("1 hour");

        const monitor = yield* startMonitor(O.some(STATE_DIRECTORY));
        yield* monitor.started;
        const status = yield* readStatus;

        expect(status).toStrictEqual({
          consecutiveFailures: 0,
          label: "none",
          lastSuccessAt: "1970-01-01T00:00:00.000Z",
          state: "running",
        });
      })
    );
  });

  it.layer(StatusLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "replaces a file that is not a status, and says so once",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const logs = yield* CapturedLogs;
        yield* fs.makeDirectory(STATE_DIRECTORY, { recursive: true });
        yield* fs.writeFileString(STATUS_FILE, "not a status");

        const monitor = yield* startMonitor(O.some(STATE_DIRECTORY));
        yield* monitor.started;
        const status = yield* readStatus;
        const lines = yield* logs.named(UNREADABLE);

        expect(status).toStrictEqual({
          consecutiveFailures: 0,
          label: "none",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(lines).toStrictEqual([{ level: "Warn", parts: [UNREADABLE, { reason: "not-a-status" }] }]);
      })
    );
  });

  it.layer(
    Layer.mergeAll(
      CapturedLogsLayer,
      Path.layer,
      FileSystem.layerNoop({
        makeDirectory: () => Effect.fail(denied("makeDirectory")),
        readFileString: () => Effect.fail(denied("readFileString")),
      })
    ),
    { timeout: "10 seconds" }
  )((it) => {
    it.effect(
      "goes on, with one warning each, when the file cannot be read and cannot be written",
      Effect.fnUntraced(function* () {
        const logs = yield* CapturedLogs;

        const monitor = yield* startMonitor(O.some(STATE_DIRECTORY));
        const status = yield* monitor.failed("mailbox: transport");
        const unreadable = yield* logs.named(UNREADABLE);
        const notWritten = yield* logs.named(NOT_WRITTEN);

        expect(summaryOf(status)).toStrictEqual({
          consecutiveFailures: 1,
          label: "mailbox: transport",
          lastSuccessAt: "never",
          state: "running",
        });
        expect(unreadable).toStrictEqual([{ level: "Warn", parts: [UNREADABLE, { reason: "PermissionDenied" }] }]);
        expect(notWritten).toStrictEqual([{ level: "Warn", parts: [NOT_WRITTEN, { reason: "PermissionDenied" }] }]);
      })
    );
  });

  it.layer(WatchLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "logs one error line per outage: at six hours, not again while it lasts, and again after a success",
      Effect.fnUntraced(function* () {
        const monitor = yield* DocketLoopMonitor;
        const logs = yield* CapturedLogs;
        const countLines = Effect.map(logs.named(SIX_HOURS), A.length);
        yield* Effect.forkChild(watchDocketLoop);
        yield* asleepUntil(60_000);

        yield* TestClock.adjust("359 minutes");
        const before = yield* countLines;
        yield* TestClock.adjust("1 minute");
        const atSixHours = yield* countLines;
        yield* TestClock.adjust("7 hours");
        const whileItLasts = yield* countLines;
        yield* monitor.succeeded;
        yield* TestClock.adjust("359 minutes");
        const afterSuccess = yield* countLines;
        yield* TestClock.adjust("1 minute");
        const lines = yield* logs.named(SIX_HOURS);

        expect([before, atSixHours, whileItLasts, afterSuccess]).toStrictEqual([0, 1, 1, 1]);
        expect(lines).toStrictEqual(
          A.map(["1970-01-01T00:00:00.000Z", "1970-01-01T13:00:00.000Z"], (quietSince) => ({
            level: "Error",
            parts: [SIX_HOURS, { consecutiveFailures: 0, label: "none", quietSince, state: "running" }],
          }))
        );
      })
    );
  });

  it.layer(WatchLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "logs the line once for a loop that has stopped, with its label",
      Effect.fnUntraced(function* () {
        const monitor = yield* DocketLoopMonitor;
        const logs = yield* CapturedLogs;
        yield* Effect.forkChild(watchDocketLoop);
        yield* asleepUntil(60_000);

        yield* monitor.failed("mailbox: transport");
        yield* monitor.stopped("mailbox: transport");
        yield* TestClock.adjust("13 hours");
        const lines = yield* logs.named(SIX_HOURS);

        expect(lines).toStrictEqual([
          {
            level: "Error",
            parts: [
              SIX_HOURS,
              {
                consecutiveFailures: 1,
                label: "mailbox: transport",
                quietSince: "1970-01-01T00:00:00.000Z",
                state: "stopped",
              },
            ],
          },
        ]);
      })
    );
  });
});
