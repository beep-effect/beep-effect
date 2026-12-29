import { GateRecord } from "@beep/gate-report/GateRecord";
import { GateReport, Totals } from "@beep/gate-report/GateReport";
import {
  AnyTaskOutcomeRecord,
  ciTaskOutcomesCommand,
  findJobGateRecords,
  GateFeedEntry,
  TaskOutcomeRecord,
  TaskOutcomeRecordV2,
  taskOutcomeArtifactPrefix,
  taskOutcomesOf,
  writeTaskOutcomes,
} from "@beep/repo-cli/commands/Ci";
import { RecordTarget } from "@beep/repo-gate-record/GatePaths";
import { GateRecordStore } from "@beep/repo-gate-record/GateRecordStore";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";
import type { HostedTaskOutcome } from "@beep/repo-cli/commands/Ci";

const encode = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const decodeRecord = S.decodeUnknownEffect(S.fromJsonString(TaskOutcomeRecord));
const decodeRecordV2 = S.decodeUnknownEffect(S.fromJsonString(TaskOutcomeRecordV2));
const decodeAnyRecord = S.decodeUnknownEffect(S.fromJsonString(AnyTaskOutcomeRecord));
const encodeRecordV2 = S.encodeEffect(S.fromJsonString(TaskOutcomeRecordV2));
const encodeRecord = S.encodeEffect(S.fromJsonString(TaskOutcomeRecord));

const RUN = 9_000_001;

const outcomeRows = (rows: ReadonlyArray<HostedTaskOutcome>) => A.map(rows, (row) => `${row.task}=${row.outcome}`);

const sameRecord = S.toEquivalence(TaskOutcomeRecord);
it.effect.prop(
  "generated task-outcome records round-trip through the record codec",
  [Arbitrary.schema(TaskOutcomeRecord)],
  Effect.fnUntraced(function* ([generated]) {
    const text = yield* encodeRecord(generated);
    const decoded = yield* decodeRecord(text);
    assertTrue(sameRecord(decoded, generated));
    const again = yield* encodeRecord(decoded);
    strictEqual(again, text);
  }),
  { arbitrary: fcRuns(50) }
);

const sameRecordV2 = S.toEquivalence(TaskOutcomeRecordV2);
it.effect.prop(
  "generated task-outcomes/v2 records round-trip through the record codec",
  [Arbitrary.schema(TaskOutcomeRecordV2)],
  Effect.fnUntraced(function* ([generated]) {
    const text = yield* encodeRecordV2(generated);
    const decoded = yield* decodeRecordV2(text);
    assertTrue(sameRecordV2(decoded, generated));
    const again = yield* encodeRecordV2(decoded);
    strictEqual(again, text);
  }),
  { arbitrary: fcRuns(50) }
);

it.effect(
  "the reader decodes a v1 and a v2 record and refuses an unknown version; a feed entry path never climbs out of the repository",
  () =>
    Effect.gen(function* () {
      const v1 = yield* decodeAnyRecord('{"schemaVersion":"task-outcomes/v1","job":"SAST","tasks":[]}');
      const v2 = yield* decodeAnyRecord(
        '{"schemaVersion":"task-outcomes/v2","job":"SAST","tasks":[],"reports":[{"gate":"test","subject":"@beep/a","record":"packages/a/.beep/gates/test/report.json","log":"packages/a/.beep/gates/test/report.log"}]}'
      );
      deepStrictEqual([v1.schemaVersion, v2.schemaVersion], ["task-outcomes/v1", "task-outcomes/v2"]);
      assertTrue(AnyTaskOutcomeRecord.guards["task-outcomes/v2"](v2));
      deepStrictEqual(
        AnyTaskOutcomeRecord.guards["task-outcomes/v2"](v2) ? A.map(v2.reports, (entry) => entry.record) : [],
        ["packages/a/.beep/gates/test/report.json"]
      );
      const refused = yield* decodeAnyRecord('{"schemaVersion":"task-outcomes/v3","job":"SAST","tasks":[]}').pipe(
        Effect.flip
      );
      strictEqual(refused._tag, "SchemaError");
      assertTrue(!S.is(GateFeedEntry)({ gate: "test", subject: "@beep/a", record: "../a.json", log: "a.log" }));
    })
);

it.effect("maps exit codes to outcomes and keeps the strongest evidence across summaries", () =>
  Effect.sync(() => {
    const rows = taskOutcomesOf([
      {
        tasks: [
          { taskId: "@beep/c#test", execution: { exitCode: 0 } },
          { taskId: "@beep/a#test", execution: { exitCode: 2 } },
          { taskId: "@beep/b#test" },
          // Turbo writes a killed task, or a failure with no code, as `exitCode: null`.
          { taskId: "@beep/d#test", execution: { exitCode: null } },
          // e passed, then a later invocation killed it; f was killed in one and never ran in the other.
          { taskId: "@beep/e#test", execution: { exitCode: 0 } },
          { taskId: "@beep/f#test", execution: { exitCode: null } },
          // g was killed, then passed; h was killed, then failed.
          { taskId: "@beep/g#test", execution: { exitCode: null } },
          { taskId: "@beep/h#test", execution: { exitCode: null } },
        ],
      },
      {
        tasks: [
          { taskId: "@beep/a#test", execution: { exitCode: 0 } },
          { taskId: "@beep/b#test", execution: {} },
          { taskId: "@beep/e#test", execution: { exitCode: null } },
          { taskId: "@beep/f#test" },
          { taskId: "@beep/g#test", execution: { exitCode: 0 } },
          { taskId: "@beep/h#test", execution: { exitCode: 1 } },
        ],
      },
      {},
    ]);
    deepStrictEqual(outcomeRows(rows), [
      "@beep/a#test=fail",
      "@beep/b#test=not-run",
      "@beep/c#test=pass",
      "@beep/d#test=unknown",
      "@beep/e#test=unknown",
      "@beep/f#test=unknown",
      "@beep/g#test=unknown",
      "@beep/h#test=fail",
    ]);
    strictEqual(taskOutcomeArtifactPrefix(RUN, 2), `task-outcomes-${RUN}-2-`);
  })
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), { timeout: "30 seconds" })("ci task-outcomes", (it) => {
  it.effect(
    "the command writes one record from every run summary, stamped with the run identity, indexing every gate record in the checkout and failing on one that does not decode",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-task-outcomes-" });
        const root = yield* fs.realPath(temp);
        const manifest = yield* encode({ name: "fixture", private: true, workspaces: [] });
        yield* fs.writeFileString(path.join(root, "package.json"), manifest);
        yield* fs.makeDirectory(path.join(root, ".turbo", "runs"), { recursive: true });
        const first = yield* encode({ tasks: [{ taskId: "@beep/a#test", execution: { exitCode: 0 } }] });
        const second = yield* encode({ tasks: [{ taskId: "@beep/b#test", execution: { exitCode: 1 } }] });
        yield* fs.writeFileString(path.join(root, ".turbo", "runs", "1.json"), first);
        yield* fs.writeFileString(path.join(root, ".turbo", "runs", "2.json"), second);
        const out = ".beep/ci-task-outcomes/record.json";
        const gateReport = (gate: string, subject: string) =>
          GateRecord.make({
            generatedAt: DateTime.makeUnsafe(0),
            report: GateReport.make({
              gate,
              subject,
              itemKind: "test",
              runId: "r1",
              startedAt: DateTime.makeUnsafe(0),
              durationMs: 0,
              inputFingerprint: "x",
              reason: "failed",
              outcome: "some-fail",
              units: [],
              items: [],
              totals: Totals.make({ collected: 1, failed: 1 }),
            }),
          });
        const store = yield* GateRecordStore.make(root);
        const packageTarget = RecordTarget.cases.PackageTarget.make({ packageDir: "packages/a", gate: "test" });
        yield* store.writeLog(packageTarget, Stream.make(new TextEncoder().encode("raw\n")));
        yield* store.writeRecord(packageTarget, gateReport("test", "@beep/a"));
        yield* store.writeRecord(
          RecordTarget.cases.RootTarget.make({ gate: "check", runId: "20261122T100000000Z-0001" }),
          gateReport("check", "@beep/root")
        );
        yield* fs.makeDirectory(path.join(root, "packages", "b", ".beep", "gates", "Bad_Gate"), { recursive: true });
        yield* fs.writeFileString(path.join(root, "packages", "b", ".beep", "gates", "Bad_Gate", "report.json"), "{}");
        yield* fs.makeDirectory(path.join(root, ".beep", "gates", "check"), { recursive: true });
        yield* fs.writeFileString(path.join(root, ".beep", "gates", "check", "-bad run.json"), "{}");
        yield* fs.makeDirectory(path.join(root, "node_modules", "x", ".beep", "gates", "test"), { recursive: true });
        yield* fs.writeFileString(path.join(root, "node_modules", "x", ".beep", "gates", "test", "report.json"), "{}");
        const scratch = path.join(root, "packages", "c", "tmp", "checkout", "packages", "d", ".beep", "gates", "test");
        yield* fs.makeDirectory(scratch, { recursive: true });
        yield* fs.writeFileString(path.join(scratch, "report.json"), "{}");
        const found = yield* findJobGateRecords(root);
        deepStrictEqual(
          A.map(found, (entry) => [entry.target._tag, entry.report.subject, entry.logBytes]),
          [
            ["RootTarget", "@beep/root", O.none()],
            ["PackageTarget", "@beep/a", O.some(4)],
          ]
        );
        yield* writeTaskOutcomes(root, "Test Unit (unit-a)", out).pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnvRecord({ GITHUB_RUN_ID: `${RUN}`, GITHUB_RUN_ATTEMPT: "1" })
          )
        );
        const text = yield* fs.readFileString(path.join(root, out));
        const written = yield* decodeRecordV2(text);
        deepStrictEqual(
          [written.job, written.runId, written.runAttempt, outcomeRows(written.tasks)],
          ["Test Unit (unit-a)", O.some(RUN), O.some(1), ["@beep/a#test=pass", "@beep/b#test=fail"]]
        );
        deepStrictEqual(written.reports, [
          GateFeedEntry.make({
            gate: "check",
            subject: "@beep/root",
            record: ".beep/gates/check/20261122T100000000Z-0001.json",
            log: ".beep/gates/check/20261122T100000000Z-0001.log",
          }),
          GateFeedEntry.make({
            gate: "test",
            subject: "@beep/a",
            record: "packages/a/.beep/gates/test/report.json",
            log: "packages/a/.beep/gates/test/report.log",
          }),
        ]);
        yield* fs.writeFileString(path.join(root, "packages", "a", ".beep", "gates", "test", "report.json"), "{}");
        const refused = yield* Effect.flip(findJobGateRecords(root));
        strictEqual(
          refused.message,
          "packages/a/.beep/gates/test/report.json is not a readable gate-report/v1 record."
        );
        // A job that stopped before Turbo ran leaves no `.turbo/runs/`: its record has no tasks.
        const bare = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-task-outcomes-bare-" });
        const none = yield* writeTaskOutcomes(bare, "Lint (lint-1)", "record.json").pipe(
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({}))
        );
        deepStrictEqual([none.tasks, none.runId, none.reports], [[], O.none(), []]);
      })
  );
});

// The command resolves the checkout it runs in, so it reads this checkout's own `.turbo/runs/` (whatever summaries
// it holds) and writes only to the scratch path it is given.
const CommandLayer = Layer.mergeAll(
  NodeServices.layer,
  Stdio.layerTest({ stdinIsTerminal: Effect.succeed(false), stdoutIsTerminal: Effect.succeed(false) }),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: () => Effect.void,
    })
  ),
  TestConsole.layer
);
const runTaskOutcomesCommand = Command.runWith(ciTaskOutcomesCommand, { version: "0.0.0" });

it.layer(CommandLayer, { timeout: "60 seconds" })("ci task-outcomes command", (it) => {
  it.effect("writes a decodable record for the checkout it runs in", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-task-outcomes-command-" });
      const out = path.join(temp, "out", "record.json");
      yield* runTaskOutcomesCommand(["--job-name", "SAST", "--out", out]);
      const text = yield* fs.readFileString(out);
      const written = yield* decodeRecordV2(text);
      strictEqual(written.job, "SAST");
    })
  );
});
